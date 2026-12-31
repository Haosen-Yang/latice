package app.latice.reader;

import android.content.Context;
import android.graphics.Rect;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.webkit.WebView;

/** Keep WebView's selection handles, but show only one menu over a book excerpt. */
final class ReaderWebView extends WebView {
    private ActionMode selection;
    private boolean excerpt;

    ReaderWebView(Context context) {
        super(context);
    }

    void excerptActions(boolean visible) {
        if (visible == excerpt) return;
        excerpt = visible;
        if (selection != null) selection.invalidate();
    }

    @Override public ActionMode startActionMode(ActionMode.Callback original, int type) {
        if (type != ActionMode.TYPE_FLOATING) return super.startActionMode(original, type);
        return super.startActionMode(new ActionMode.Callback2() {
            @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) {
                if (!original.onCreateActionMode(mode, menu)) return false;
                selection = mode;
                return true;
            }

            @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
                boolean changed = original.onPrepareActionMode(mode, menu);
                // Editors and other fields keep the native cut/copy/paste menu.
                // Do not finish the action mode: that would drop the selection.
                if (!excerpt) return changed;
                menu.clear();
                return true;
            }

            @Override public void onGetContentRect(ActionMode mode, View view, Rect out) {
                if (original instanceof ActionMode.Callback2)
                    ((ActionMode.Callback2) original).onGetContentRect(mode, view, out);
                else super.onGetContentRect(mode, view, out);
            }

            @Override public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
                return original.onActionItemClicked(mode, item);
            }

            @Override public void onDestroyActionMode(ActionMode mode) {
                if (selection == mode) selection = null;
                original.onDestroyActionMode(mode);
            }
        }, type);
    }
}
