package com.seedwave.music;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;

public class SeedWaveWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_WIDGET_CMD = "com.seedwave.music.WIDGET_CMD";

    public static void updateAllWidgets(Context context, String title, String artist, boolean playing) {
        if (context == null) return;
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, SeedWaveWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) return;

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_seedwave);
            views.setTextViewText(R.id.widget_title, title != null && !title.isEmpty() ? title : "SeedWave");
            views.setTextViewText(R.id.widget_artist, artist != null && !artist.isEmpty() ? artist : "Моя волна");
            views.setTextViewText(R.id.widget_play, playing ? "⏸" : "▶");

            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, 10, openIntent, flags));

            views.setOnClickPendingIntent(R.id.widget_prev, makeCmdIntent(context, "prev", 11, flags));
            views.setOnClickPendingIntent(R.id.widget_play, makeCmdIntent(context, "toggle", 12, flags));
            views.setOnClickPendingIntent(R.id.widget_next, makeCmdIntent(context, "next", 13, flags));

            mgr.updateAppWidget(ids, views);
        } catch (Throwable ignored) {}
    }

    private static PendingIntent makeCmdIntent(Context ctx, String cmd, int reqCode, int flags) {
        Intent i = new Intent(ctx, SeedWaveWidgetProvider.class);
        i.setAction(ACTION_WIDGET_CMD);
        i.putExtra("cmd", cmd);
        return PendingIntent.getBroadcast(ctx, reqCode, i, flags);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateAllWidgets(context, "SeedWave", "Открой Мою волну", false);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && ACTION_WIDGET_CMD.equals(intent.getAction())) {
            String cmd = intent.getStringExtra("cmd");
            if (cmd != null) {
                MainActivity.dispatchMediaCommand(cmd);
            }
        }
    }
}
