// Spec §4.5: the fog incident loop. Owner permission and the physical stop run in parallel,
// so a fast arrival at the dhaba is never lost while the owner thinks.
const RETRY = [{ ErrorEquals: ['Lambda.ServiceException', 'Lambda.TooManyRequestsException', 'Lambda.SdkClientException'], IntervalSeconds: 2, MaxAttempts: 3, BackoffRate: 2 }];
const ctx = { 'tripId.$': '$.tripId', 'hazard.$': '$.hazard', 'driverKm.$': '$.driverKm', 'nowIso.$': '$.nowIso', 'incidentId.$': '$.inc.incidentId' };

export function incidentDefinition(stepsArn: string) {
  const call = (step: string, next: string | null, extra: Record<string, unknown> = {}) => ({
    Type: 'Task', Resource: 'arn:aws:states:::lambda:invoke',
    Parameters: { FunctionName: stepsArn, Payload: { step, ...ctx, ...extra } },
    ResultPath: null, Retry: RETRY, ...(next ? { Next: next } : { End: true }),
  });
  const wait = (step: string, timeoutPath: string, next: string | null, onTimeout: string) => ({
    Type: 'Task', Resource: 'arn:aws:states:::lambda:invoke.waitForTaskToken',
    Parameters: { FunctionName: stepsArn, Payload: { step, ...ctx, 'token.$': '$$.Task.Token' } },
    TimeoutSecondsPath: timeoutPath, ResultPath: null, Retry: RETRY,
    Catch: [{ ErrorEquals: ['States.Timeout'], ResultPath: null, Next: onTimeout }], ...(next ? { Next: next } : { End: true }),
  });
  return {
    Comment: 'Kohra Saathi fog incident: alert -> owner permission + geofenced stop -> recovery -> resume',
    TimeoutSeconds: 86400,
    StartAt: 'CreateIncident',
    States: {
      CreateIncident: { Type: 'Task', Resource: 'arn:aws:states:::lambda:invoke',
        Parameters: { FunctionName: stepsArn, Payload: { step: 'create', 'tripId.$': '$.tripId', 'hazard.$': '$.hazard', 'driverKm.$': '$.driverKm', 'nowIso.$': '$.nowIso' } },
        ResultSelector: { 'incidentId.$': '$.Payload.incidentId', 'hazardKm.$': '$.Payload.hazardKm' }, ResultPath: '$.inc', Retry: RETRY, Next: 'FindSafeStop' },
      FindSafeStop: call('findStop', 'TellDriverToStop'),
      TellDriverToStop: call('alertDriver', 'OwnerAndStop'),
      OwnerAndStop: {
        Type: 'Parallel', ResultPath: null, Next: 'RecoveryWait',
        Branches: [
          { StartAt: 'AskOwnerPermission', States: {
            AskOwnerPermission: wait('askOwner', '$.timers.ownerTimeoutSec', 'TellDriverOwnerSaysStop', 'OwnerSilent'),
            TellDriverOwnerSaysStop: call('ownerApproved', null),
            OwnerSilent: call('ownerSilent', null),
          } },
          { StartAt: 'WaitForTruckToStop', States: {
            WaitForTruckToStop: wait('saveStopToken', '$.timers.stopTimeoutSec', null, 'EscalateNotStopped'),
            EscalateNotStopped: call('escalate', 'WaitForTruckToStopAgain'),
            WaitForTruckToStopAgain: wait('saveStopToken', '$.timers.stopTimeoutSec', null, 'GaveUpWaitingForStop'),
            GaveUpWaitingForStop: { Type: 'Pass', End: true },
          } },
        ],
      },
      RecoveryWait: { Type: 'Wait', SecondsPath: '$.timers.recoveryWaitSec', Next: 'CheckRecovery' },
      CheckRecovery: { Type: 'Task', Resource: 'arn:aws:states:::lambda:invoke',
        Parameters: { FunctionName: stepsArn, Payload: { step: 'checkRecovery', ...ctx } },
        ResultSelector: { 'recovered.$': '$.Payload.recovered', 'vis.$': '$.Payload.vis' }, ResultPath: '$.recovery', Retry: RETRY, Next: 'FogLifted?' },
      'FogLifted?': { Type: 'Choice', Choices: [{ Variable: '$.recovery.recovered', BooleanEquals: true, Next: 'TellDriverSafeToGo' }], Default: 'RecoveryWait' },
      TellDriverSafeToGo: call('resume', 'CloseIncident', { 'recovery.$': '$.recovery' }),
      CloseIncident: call('close', null),
    },
  };
}
