import {z} from 'zod';
// The site's security policy forbids eval, so zod must not probe for it (the probe shows up as a policy warning in the
// browser). Validation works the same without it.
z.config({jitless: true});
