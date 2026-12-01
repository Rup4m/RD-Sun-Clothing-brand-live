// Must be imported before the app module so env() sees it: no cron jobs while importing history.
process.env.JOBS_ENABLED = 'false';
process.env.REDIS_URL = '';
