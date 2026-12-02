/// <reference types="vite/client" />

interface Window {
  pdfStudioHtmlDrop?: boolean;
  chrome?: {webview?: {postMessageWithAdditionalObjects:(message:string,files:File[])=>void}};
}
