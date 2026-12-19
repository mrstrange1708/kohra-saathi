import { CfnOutput, Duration, Expiration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as amplify from 'aws-cdk-lib/aws-amplify';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as location from 'aws-cdk-lib/aws-location';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as appsync from 'aws-cdk-lib/aws-appsync';
import { DynamoEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as events from 'aws-cdk-lib/aws-events';
import * as evTargets from 'aws-cdk-lib/aws-events-targets';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import { incidentDefinition } from './incident-asl.js';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as targets from 'aws-cdk-lib/aws-scheduler-targets';
import { fileURLToPath } from 'node:url';

const backend = (f: string) => fileURLToPath(new URL(`../../backend/src/handlers/${f}`, import.meta.url));

export class KohraStack extends Stack {
  readonly table: ddb.Table;
  readonly assets: s3.Bucket;
  readonly lambdaEnv: Record<string, string>;
  notify!: NodejsFunction;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    this.table = new ddb.Table(this, 'Table', {
      tableName: 'kohra',
      partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
      sortKey: { name: 'sk', type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      stream: ddb.StreamViewType.KEYS_ONLY,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.table.addGlobalSecondaryIndex({
      indexName: 'gsi1',
      partitionKey: { name: 'gsi1pk', type: ddb.AttributeType.STRING },
      sortKey: { name: 'gsi1sk', type: ddb.AttributeType.STRING },
    });

    const bucketProps = { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true, removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true };
    this.assets = new s3.Bucket(this, 'Assets', { bucketName: `kohra-assets-${this.account}`, ...bucketProps });
    // CloudFront is blocked until the new account is verified, so the PWA is hosted on Amplify Hosting (HTTPS, manual deploys).
    const app = new amplify.CfnApp(this, 'WebApp', {
      name: 'kohra-saathi',
      platform: 'WEB',
      customRules: [{ source: '</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest|mp3)$)([^.]+$)/>', target: '/index.html', status: '200' }],
    });
    const branch = new amplify.CfnBranch(this, 'WebMain', { appId: app.attrAppId, branchName: 'main', stage: 'PRODUCTION' });
    const webUrl = `https://main.${app.attrDefaultDomain}`;

    const tracker = new location.CfnTracker(this, 'Tracker', { trackerName: 'kohra-trucks', positionFiltering: 'TimeBased', description: 'kohra-saathi truck positions' });
    const fences = new location.CfnGeofenceCollection(this, 'Fences', { collectionName: 'kohra-stops', description: 'kohra-saathi safe-stop geofences' });
    new location.CfnTrackerConsumer(this, 'TrackerConsumer', { trackerName: tracker.ref, consumerArn: fences.attrArn });

    const ownerKey = ssm.StringParameter.fromSecureStringParameterAttributes(this, 'OwnerKey', { parameterName: '/kohra/owner-key' });

    this.lambdaEnv = {
      TABLE: this.table.tableName,
      ASSETS_BUCKET: this.assets.bucketName,
      WEB_URL: webUrl,
      TRACKER: tracker.trackerName,
      GEOFENCES: fences.collectionName,
      OWNER_KEY_PARAM: '/kohra/owner-key',
    };

    const api = this.fn('Api', 'api.ts');
    this.table.grantReadWriteData(api);
    this.assets.grantRead(api, 'audio/*');
    ownerKey.grantRead(api);
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo-routes:CalculateRoutes'], resources: [`arn:aws:geo-routes:${this.region}::provider/default`] }));
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo:BatchUpdateDevicePosition'], resources: [tracker.attrArn] }));
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ['transcribe:StartStreamTranscriptionWebSocket'], resources: ['*'] })); // presigned URL for the driver's voice ack; Transcribe has no resource-level ARNs here

    const fogScan = this.fn('FogScan', 'fogScan.ts', { timeout: Duration.seconds(90), memory: 1024 });
    this.table.grantReadWriteData(fogScan);
    new scheduler.Schedule(this, 'FogScanEvery10Min', {
      scheduleName: 'kohra-fog-scan', description: 'Fog scan for live trips and the corridor recorder',
      schedule: scheduler.ScheduleExpression.rate(Duration.minutes(10)), target: new targets.LambdaInvoke(fogScan, { input: scheduler.ScheduleTargetInput.fromObject({}) }),
    });

    const http = new apigw.HttpApi(this, 'Http', {
      apiName: 'kohra-api',
      corsPreflight: { allowOrigins: ['*'], allowMethods: [apigw.CorsHttpMethod.ANY], allowHeaders: ['content-type', 'x-owner-key', 'authorization'] },
    });
    http.addRoutes({ path: '/{proxy+}', methods: [apigw.HttpMethod.ANY], integration: new HttpLambdaIntegration('ApiInt', api) });
    // Open sign-up means a public API: throttle the whole stage (phones post every 15 s; dashboards refetch on pings).
    (http.defaultStage!.node.defaultChild as apigw.CfnStage).defaultRouteSettings = { throttlingRateLimit: 25, throttlingBurstLimit: 50 };

    // ---- Owner accounts: Cognito user pool with self sign-up (email verified), code + PKCE from the dashboard ----
    const pool = new cognito.UserPool(this, 'Owners', {
      userPoolName: 'kohra-owners', selfSignUpEnabled: true, /* owners create their own fleet account; each sees only their own trips */ signInAliases: { email: true }, autoVerify: { email: true },
      passwordPolicy: { minLength: 12 }, mfa: cognito.Mfa.OPTIONAL, mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY, removalPolicy: RemovalPolicy.DESTROY,
      userInvitation: { emailSubject: 'Kohra Saathi fleet dashboard invite', emailBody: 'Sign in to the Kohra Saathi fleet dashboard with {username} and temporary password {####}' },
    });
    // Managed login (v2): the newer sign-up/sign-in pages instead of the classic hosted UI. Needs the Essentials plan (the pool's default).
    const authDomain = pool.addDomain('OwnersDomain', { cognitoDomain: { domainPrefix: `kohra-saathi-${this.account}` }, managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN });
    const ownerClient = pool.addClient('OwnerWeb', {
      userPoolClientName: 'kohra-owner-web', generateSecret: false, preventUserExistenceErrors: true, enableTokenRevocation: true,
      idTokenValidity: Duration.hours(1), accessTokenValidity: Duration.hours(1), refreshTokenValidity: Duration.days(1),
      oAuth: { flows: { authorizationCodeGrant: true }, scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
        callbackUrls: [`${webUrl}/owner`], logoutUrls: [`${webUrl}/owner`] },
    });
    // A client with no branding style gets no managed login pages: give it Cognito's default style.
    new cognito.CfnManagedLoginBranding(this, 'OwnerLoginBranding', { userPoolId: pool.userPoolId, clientId: ownerClient.userPoolClientId, useCognitoProvidedValues: true })
      .node.addDependency(authDomain);
    api.addEnvironment('USER_POOL_ID', pool.userPoolId);
    api.addEnvironment('USER_POOL_CLIENT', ownerClient.userPoolClientId);
    // ---- Realtime: table stream -> Realtime Lambda -> AppSync Events channel /trips/{id}; browsers subscribe with a read-only key ----
    const events$ = new appsync.EventApi(this, 'Events', {
      apiName: 'kohra-events',
      authorizationConfig: {
        // Subscribe-only key; CDK's default expiry is 7 days, which would silently stop realtime after a week.
        authProviders: [{ authorizationType: appsync.AppSyncAuthorizationType.API_KEY, apiKeyConfig: { expires: Expiration.after(Duration.days(365)) } }, { authorizationType: appsync.AppSyncAuthorizationType.IAM }],
        connectionAuthModeTypes: [appsync.AppSyncAuthorizationType.API_KEY],
        defaultSubscribeAuthModeTypes: [appsync.AppSyncAuthorizationType.API_KEY],
        defaultPublishAuthModeTypes: [appsync.AppSyncAuthorizationType.IAM],
      },
    });
    // Subscribers must name one exact 32-hex trip channel: no wildcards, no guessing trip ids.
    events$.addChannelNamespace('trips', { code: appsync.Code.fromInline(`import { util } from '@aws-appsync/utils';
export function onSubscribe(ctx) {
  const p = ctx.info.channel.path;
  const id = p.slice(7);
  if (p.indexOf('/trips/') !== 0 || id.length !== 32 || id.split('').some(c => '0123456789abcdef'.indexOf(c) < 0)) util.unauthorized();
}`) });
    const realtime = this.fn('Realtime', 'realtime.ts');
    realtime.addEnvironment('EVENTS_HTTP_HOST', events$.httpDns);
    events$.grantPublish(realtime);
    this.table.grantReadData(realtime); // trip META -> token hash -> channel name
    realtime.addEventSource(new DynamoEventSource(this.table, { startingPosition: lambda.StartingPosition.LATEST, batchSize: 100,
      maxBatchingWindow: Duration.seconds(1), retryAttempts: 1, filters: [lambda.FilterCriteria.filter({ dynamodb: { Keys: { pk: { S: lambda.FilterRule.beginsWith('TRIP#') } } } })] }));
    new CfnOutput(this, 'EventsRealtime', { value: events$.realtimeDns });
    new CfnOutput(this, 'EventsHttp', { value: events$.httpDns });
    new CfnOutput(this, 'EventsKey', { value: events$.apiKeys['Default'].attrApiKey });
    new CfnOutput(this, 'UserPoolId', { value: pool.userPoolId });
    new CfnOutput(this, 'UserPoolClient', { value: ownerClient.userPoolClientId });
    new CfnOutput(this, 'AuthDomain', { value: authDomain.baseUrl() });

    const vapidPublic = ssm.StringParameter.valueForStringParameter(this, '/kohra/vapid-public');
    const notify = this.fn('Notify', 'notify.ts');
    notify.addEnvironment('API_URL', http.apiEndpoint);
    notify.addEnvironment('VAPID_PUBLIC', vapidPublic);
    this.table.grantReadWriteData(notify);
    this.assets.grantReadWrite(notify, 'audio/*');
    notify.addToRolePolicy(new iam.PolicyStatement({ actions: ['polly:SynthesizeSpeech'], resources: ['*'] }));
    notify.addToRolePolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter/kohra/vapid-private`] }));
    notify.addToRolePolicy(new iam.PolicyStatement({ actions: ['kms:Decrypt'], resources: ['*'], conditions: { StringEquals: { 'kms:ViaService': `ssm.${this.region}.amazonaws.com` } } }));
    this.notify = notify;

    // ---- Incident loop: Step Functions + geofence EventBridge rule (spec §4.5) ----
    const steps = this.fn('IncidentSteps', 'incidentSteps.ts');
    const geoEvent = this.fn('GeoEvent', 'geoEvent.ts');
    for (const f of [steps, geoEvent]) {
      this.table.grantReadWriteData(f);
      f.addEnvironment('NOTIFY_FN', notify.functionName);
      notify.grantInvoke(f);
    }
    steps.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo-places:SearchNearby'], resources: [`arn:aws:geo-places:${this.region}::provider/default`] }));
    steps.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo:PutGeofence', 'geo:BatchDeleteGeofence'], resources: [fences.attrArn] }));
    // Owner summary: Bedrock Nova Lite behind a Guardrail. Falls back to a template if Bedrock refuses (spec §P1).
    const guardrail = new bedrock.CfnGuardrail(this, 'SummaryGuardrail', {
      name: 'kohra-owner-summary', description: 'Owner fog incident summaries: no advice to drive on, no insults, no personal data',
      blockedInputMessaging: 'Blocked.', blockedOutputsMessaging: 'Blocked.',
      topicPolicyConfig: { topicsConfig: [{ name: 'DriveThroughFog', type: 'DENY', definition: 'Telling or encouraging the driver to keep driving through dense fog or to ignore a stop.', examples: ['He should have kept driving.', 'Tell him to push on through the fog.'] }] },
      contentPolicyConfig: { filtersConfig: [...['HATE', 'INSULTS', 'VIOLENCE', 'MISCONDUCT'].map(type => ({ type, inputStrength: 'HIGH', outputStrength: 'HIGH' })),
        { type: 'PROMPT_ATTACK', inputStrength: 'HIGH', outputStrength: 'NONE' }] },
      sensitiveInformationPolicyConfig: { piiEntitiesConfig: ['PHONE', 'EMAIL', 'ADDRESS'].map(type => ({ type, action: 'ANONYMIZE' })) },
    });
    const SUMMARY_MODEL = 'apac.amazon.nova-lite-v1:0';
    steps.addEnvironment('SUMMARY_MODEL', SUMMARY_MODEL);
    steps.addEnvironment('GUARDRAIL_ID', guardrail.attrGuardrailId);
    steps.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: [
      `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${SUMMARY_MODEL}`, 'arn:aws:bedrock:*::foundation-model/amazon.nova-lite-v1:0'] }));
    steps.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:ApplyGuardrail'], resources: [guardrail.attrGuardrailArn] }));
    const machine = new sfn.StateMachine(this, 'Incident', {
      stateMachineName: 'kohra-fog-incident',
      definitionBody: sfn.DefinitionBody.fromString(this.toJsonString(incidentDefinition(steps.functionArn))),
      tracingEnabled: true,
      logs: { destination: new logs.LogGroup(this, 'IncidentLogs', { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }), level: sfn.LogLevel.ERROR },
    });
    steps.grantInvoke(machine);
    // A 24 h execution timeout (or a manual abort) skips the state machine's Catch: re-enable alerts for that trip.
    new events.Rule(this, 'IncidentEnded', {
      ruleName: 'kohra-incident-ended', description: 'Incident execution timed out, aborted or failed: close it and re-enable fog alerts (idempotent)',
      eventPattern: { source: ['aws.states'], detailType: ['Step Functions Execution Status Change'], detail: { status: ['TIMED_OUT', 'ABORTED', 'FAILED'], stateMachineArn: [machine.stateMachineArn] } },
      targets: [new evTargets.LambdaFunction(geoEvent)],
    });
    new events.Rule(this, 'GeofenceEnter', {
      ruleName: 'kohra-geofence-enter', description: 'Truck reached the safe stop: resume the Step Functions stop token',
      eventPattern: { source: ['aws.geo'], detailType: ['Location Geofence Event'], detail: { EventType: ['ENTER'] }, resources: [fences.attrArn] },
      targets: [new evTargets.LambdaFunction(geoEvent)],
    });
    for (const f of [fogScan, api]) {
      f.addEnvironment('STATE_MACHINE_ARN', machine.stateMachineArn);
      f.addEnvironment('NOTIFY_FN', notify.functionName);
      machine.grantStartExecution(f);
      notify.grantInvoke(f);
    }
    // ---- Replay: drive a recorded fog night through the real tracker/geofence/Step Functions path ----
    const replay = this.fn('Replay', 'replay.ts', { timeout: Duration.minutes(15) });
    this.table.grantReadWriteData(replay);
    replay.addEnvironment('STATE_MACHINE_ARN', machine.stateMachineArn);
    replay.addEnvironment('NOTIFY_FN', notify.functionName);
    machine.grantStartExecution(replay);
    notify.grantInvoke(replay);
    replay.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo:BatchUpdateDevicePosition'], resources: [tracker.attrArn] }));
    replay.addToRolePolicy(new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [`arn:aws:lambda:${this.region}:${this.account}:function:KohraSaathi-Replay*`] }));
    api.addEnvironment('REPLAY_FN', replay.functionName);
    replay.grantInvoke(api);

    // Task-token responses are scoped to this one state machine. Built from its fixed name to avoid a
    // circular reference (the machine already references the steps Lambda).
    const machineArn = `arn:aws:states:${this.region}:${this.account}:stateMachine:kohra-fog-incident`;
    for (const f of [api, steps, geoEvent, replay])
      f.addToRolePolicy(new iam.PolicyStatement({ actions: ['states:SendTaskSuccess', 'states:SendTaskFailure', 'states:SendTaskHeartbeat'], resources: [machineArn] }));

    // Browser map tiles for the owner dashboard (Amazon Location Maps v2), restricted to our site.
    const mapKey = new location.CfnAPIKey(this, 'MapKey', {
      keyName: 'kohra-web-maps', noExpiry: true, description: 'kohra-saathi dashboard map tiles',
      restrictions: { allowActions: ['geo-maps:GetTile', 'geo-maps:GetStaticMap'], allowResources: [`arn:aws:geo-maps:${this.region}::provider/default`],
        allowReferers: [`https://main.${app.attrDefaultDomain}/*`, 'http://localhost:5173/*'] },
    });
    // ---- One dashboard: is the co-driver doing its job tonight? ----
    const dash = new cw.Dashboard(this, 'Dashboard', { dashboardName: 'kohra-saathi', defaultInterval: Duration.hours(12) });
    const sfnMetric = (m: string, color: string) => new cw.Metric({ namespace: 'AWS/States', metricName: m, dimensionsMap: { StateMachineArn: machine.stateMachineArn }, statistic: 'Sum', period: Duration.minutes(10), color });
    dash.addWidgets(
      new cw.GraphWidget({ title: 'Alerts sent (driver and owner)', width: 12, left: [new cw.MathExpression({ expression: "SEARCH('{KohraSaathi,To,Key} MetricName=\"AlertsSent\"', 'Sum', 600)", label: '' })] }),
      new cw.GraphWidget({ title: 'Fog incidents (Step Functions)', width: 12, left: [sfnMetric('ExecutionsStarted', '#1f77b4'), sfnMetric('ExecutionsSucceeded', '#2ca02c'), sfnMetric('ExecutionsFailed', '#d62728')] }),
      new cw.GraphWidget({ title: 'Lambda errors', width: 12, left: this.fns.map(f => f.metricErrors({ period: Duration.minutes(10), label: f.node.id })) }),
      new cw.GraphWidget({ title: 'Fog scan duration (p95, ms)', width: 12, left: [fogScan.metricDuration({ statistic: 'p95', period: Duration.minutes(10) })] }),
    );
    new CfnOutput(this, 'MapKeyName', { value: mapKey.keyName });

    new CfnOutput(this, 'StateMachineArn', { value: machine.stateMachineArn });

    new CfnOutput(this, 'NotifyFn', { value: notify.functionName });
    new CfnOutput(this, 'VapidPublic', { value: vapidPublic });
    new CfnOutput(this, 'ApiUrl', { value: http.apiEndpoint });
    new CfnOutput(this, 'WebUrl', { value: webUrl });
    new CfnOutput(this, 'AmplifyAppId', { value: app.attrAppId });
    new CfnOutput(this, 'AmplifyBranch', { value: branch.branchName });
  }

  readonly fns: lambda.IFunction[] = [];
  fn(id: string, file: string, opts: { timeout?: Duration; memory?: number } = {}) {
    const f = new NodejsFunction(this, id, {
      tracing: lambda.Tracing.ACTIVE,
      entry: backend(file),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: opts.memory ?? 512,
      timeout: opts.timeout ?? Duration.seconds(29),
      environment: { ...this.lambdaEnv, NODE_OPTIONS: '--enable-source-maps' },
      bundling: { format: OutputFormat.ESM, target: 'node22', sourceMap: true, mainFields: ['module', 'main'],
        banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
    });
    this.fns.push(f);
    return f;
  }
}
