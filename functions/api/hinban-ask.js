// ヒンバンAI のサイトの窓が呼ぶ入口（前からの URL）。中身は ask.js と同じ。
// Pages Functions は、このファイルに名前つきで書いた onRequest… だけを入口として拾う（export * では拾わず、405 になる）
import * as ask from './ask.js';
export const onRequestPost = (c) => ask.onRequestPost(c);
export const onRequestOptions = (c) => ask.onRequestOptions(c);
