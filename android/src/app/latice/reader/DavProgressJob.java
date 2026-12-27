package app.latice.reader;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** One pending revision per device. WebDAV If-Match arbitrates with foreground
 *  writes and other devices. The next foreground GET resolves a conflict. */
public final class DavProgressJob extends JobService {
    private static final int TASK = 401;
    private JobParameters current;

    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        // getPendingJob(int) is unavailable on Android 6.
        for (JobInfo job : jobs.getAllPendingJobs()) if (job.getId() == TASK) return;
        jobs.schedule(new JobInfo.Builder(TASK, new ComponentName(context, DavProgressJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setMinimumLatency(20000)
            .setBackoffCriteria(60000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .build());
    }

    static void cancel(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null) jobs.cancel(TASK);
    }

    @Override public boolean onStartJob(JobParameters params) {
        current = params;
        new Thread(() -> {
            boolean retry = LaticeDav.deliver(getApplicationContext());
            getMainExecutorCompat().post(() -> {
                if (current != params) return;
                current = null;
                jobFinished(params, retry);
            });
        }, "latice-progress").start();
        return true;
    }

    private android.os.Handler getMainExecutorCompat() {
        return new android.os.Handler(getMainLooper());
    }

    @Override public boolean onStopJob(JobParameters params) {
        current = null;
        return true;
    }
}
