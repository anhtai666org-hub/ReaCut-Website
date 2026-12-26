import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { useLanguageStore } from "./i18n";
import { installPluginBridge } from "./editor/pluginBridge";
import { installBrowserEditorAPI } from "./platform/browserEditorAPI";
if (!window.editorAPI) installBrowserEditorAPI();
installPluginBridge();
function syncLanguage() {
  const language = useLanguageStore.getState().language;
  document.documentElement.lang = language;
  void window.editorAPI?.setUILanguage?.(language).catch(console.error);
}
syncLanguage();
useLanguageStore.subscribe((state, previous) => { if (state.language !== previous.language) syncLanguage(); });
window.addEventListener("languagechange", useLanguageStore.getState().refreshSystemLanguage);
void document.fonts.load('16px "Noto Sans SC"').catch(() => []).finally(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
});
