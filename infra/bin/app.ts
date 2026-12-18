import { App, Tags } from 'aws-cdk-lib';
import { KohraStack } from '../lib/kohra-stack.js';

const app = new App();
new KohraStack(app, 'KohraSaathi', { env: { account: '501608988662', region: 'ap-south-1' }, description: 'Kohra Saathi - fog co-driver for truck drivers (AWS Winter Hacks 2026)' });
Tags.of(app).add('project', 'kohra-saathi');
