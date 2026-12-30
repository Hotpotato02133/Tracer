import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.interval('reap stalled runs', { minutes: 1 }, internal.runs.reapStalledRuns);
crons.interval('cleanup expired artifacts', { hours: 1 }, internal.retention.cleanupExpiredArtifacts);

export default crons;
