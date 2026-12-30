import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.interval('reap stalled runs', { minutes: 5 }, internal.runs.reapStalledRunsInternal);
crons.interval('cleanup expired artifacts', { hours: 6 }, internal.retention.cleanupExpiredArtifacts);

export default crons;
