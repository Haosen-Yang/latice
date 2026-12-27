package app.latice.reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import java.util.Locale;

/** Scope language overrides to interface strings. Books and speech engines keep their own locales. */
final class InterfaceLanguage {
    static final String KEY = "interfaceLanguage";
    private static final String SYSTEM = "system";

    private InterfaceLanguage() {}

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("appearance", Context.MODE_PRIVATE);
    }

    static String choice(SharedPreferences preferences) {
        return preferences.getString(KEY, SYSTEM);
    }

    static boolean supported(String tag) {
        if (tag == null) return false;
        switch (tag) {
            case SYSTEM: case "zh-Hans": case "zh-Hant": case "ja": case "ko":
            case "en": case "fr": case "de": case "es": case "ru": return true;
            default: return false;
        }
    }

    static boolean select(SharedPreferences preferences, String tag) {
        if (!supported(tag)) return false;
        if (!tag.equals(choice(preferences))) preferences.edit().putString(KEY, tag).apply();
        return true;
    }

    static Locale system() {
        Locale locale = Resources.getSystem().getConfiguration().getLocales().get(0);
        return locale != null ? locale : Locale.getDefault();
    }

    static String resolve(String tag, Locale device) {
        if (supported(tag) && !SYSTEM.equals(tag)) return tag;
        String language = device.getLanguage();
        if ("zh".equals(language)) {
            if ("Hans".equals(device.getScript())) return "zh-Hans";
            if ("Hant".equals(device.getScript())) return "zh-Hant";
            switch (device.getCountry()) {
                case "TW": case "HK": case "MO": return "zh-Hant";
                default: return "zh-Hans";
            }
        }
        return supported(language) && !SYSTEM.equals(language) ? language : "en";
    }

    static Resources strings(Context context) {
        String tag = resolve(choice(preferences(context)), system());
        Configuration override = new Configuration();
        override.setLocale(Locale.forLanguageTag(tag));
        return context.createConfigurationContext(override).getResources();
    }
}
