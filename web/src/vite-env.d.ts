/// <reference types="vite/client" />

interface Window {
  pdfStudioHtmlDrop?: boolean;
  chrome?: {webview?: import('./htmlWorkspace').HtmlBridge & {postMessageWithAdditionalObjects:(message:string,files:File[])=>void}};
}
