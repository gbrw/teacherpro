import {defineCloudflareConfig} from '@opennextjs/cloudflare';

// No incremental cache binding: the app renders per request and keeps no ISR pages.
export default defineCloudflareConfig({});
