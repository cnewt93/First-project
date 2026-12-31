export const THEME_STORAGE_KEY = "orbitrex-theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Runs inline in <head> before first paint, so the page never shows the wrong theme. Keep it in step with applyTheme in theme-switch.tsx. */
export const themeScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("${DARK_QUERY}").matches);var c=document.documentElement.classList;c.toggle("dark",d);c.toggle("light",!d)}catch(e){}})()`;
