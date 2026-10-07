// Androidネイティブ機能との橋渡し。アプリ本体(www/index.html)から window.LRNative 経由で使います。
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

const isNative = Capacitor.isNativePlatform();
const CHANNEL_ID = 'alerts';

async function ensureChannel() {
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'アラート',
      description: '予定・タスク・支払いのアラート通知',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch (e) { console.error('createChannel', e); }
}

async function permissionState() {
  if (!isNative) return 'unsupported';
  try {
    const p = await LocalNotifications.checkPermissions();
    return p.display;
  } catch (e) { return 'unsupported'; }
}

async function requestPermission() {
  if (!isNative) return 'unsupported';
  try {
    const cur = await LocalNotifications.checkPermissions();
    if (cur.display === 'granted') return 'granted';
    const res = await LocalNotifications.requestPermissions();
    return res.display;
  } catch (e) { return 'denied'; }
}

// list: [{id, title, body, at(ms), itemId}] で、予定済みの通知をすべて置き換える
async function replaceSchedule(list) {
  if (!isNative) return;
  try {
    const state = await permissionState();
    if (state !== 'granted') return;
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    if (!list.length) return;
    await LocalNotifications.schedule({
      notifications: list.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        channelId: CHANNEL_ID,
        schedule: { at: new Date(n.at), allowWhileIdle: true },
        extra: { itemId: n.itemId },
      })),
    });
  } catch (e) { console.error('replaceSchedule', e); }
}

// 動作確認用: 数秒後に通知を1件出す(id=999999 は通常の予約と重ならない)
async function sendTest(seconds) {
  if (!isNative) return false;
  const state = await requestPermission();
  if (state !== 'granted') return false;
  await ensureChannel();
  await LocalNotifications.schedule({
    notifications: [{
      id: 999999,
      title: 'ライフ・リズム テスト通知',
      body: '通知は正常に届いています。',
      channelId: CHANNEL_ID,
      schedule: { at: new Date(Date.now() + (seconds || 5) * 1000), allowWhileIdle: true },
    }],
  });
  return true;
}


// ---- 音声入力(スマホ標準の音声認識を使う) ----
function voiceError(code, detail) { const e = new Error(detail || code); e.code = code; return e; }

// 戻り値: { ok: true } / { ok: false, code: 'unsupported' | 'permission' }
async function voiceSupport() {
  if (!isNative) return { ok: false, code: 'unsupported' };
  try {
    const a = await SpeechRecognition.available();
    if (!a.available) return { ok: false, code: 'unsupported' };
  } catch (e) { return { ok: false, code: 'unsupported' }; }
  return { ok: true };
}

// 1回話しかけて、認識された文字列を返す。失敗時は e.code 付きの Error で reject
//  code: unsupported / permission / no-speech / no-match / network / busy / audio / unknown
async function voiceListen() {
  const sup = await voiceSupport();
  if (!sup.ok) throw voiceError('unsupported');
  try {
    let p = await SpeechRecognition.checkPermissions();
    if (p.speechRecognition !== 'granted') p = await SpeechRecognition.requestPermissions();
    if (p.speechRecognition !== 'granted') throw voiceError('permission');
  } catch (e) {
    if (e && e.code) throw e;
    throw voiceError('permission');
  }
  try {
    const res = await SpeechRecognition.start({ language: 'ja-JP', maxResults: 3, partialResults: false, popup: false });
    const m = res && res.matches && res.matches.length ? res.matches : null;
    if (!m) throw voiceError('no-match');
    return m;
  } catch (e) {
    if (e && e.code) throw e;
    const msg = String((e && (e.message || e)) || '');
    if (/permission/i.test(msg)) throw voiceError('permission', msg);
    if (/no speech/i.test(msg)) throw voiceError('no-speech', msg);
    if (/no match/i.test(msg)) throw voiceError('no-match', msg);
    if (/network|server/i.test(msg)) throw voiceError('network', msg);
    if (/busy/i.test(msg)) throw voiceError('busy', msg);
    if (/audio/i.test(msg)) throw voiceError('audio', msg);
    if (/not available|unavailable/i.test(msg) || (e && e.code === 'UNAVAILABLE')) throw voiceError('unsupported', msg);
    throw voiceError('unknown', msg);
  }
}
async function voiceStop() {
  if (!isNative) return;
  try { await SpeechRecognition.stop(); } catch (e) { /* ignore */ }
}

function openUrl(url) {
  if (isNative) return Browser.open({ url });
  window.open(url, '_blank', 'noopener');
}

function exitApp() { if (isNative) App.exitApp(); }

async function init() {
  if (!isNative) return;
  await ensureChannel();
  await requestPermission();
  LocalNotifications.addListener('localNotificationActionPerformed', (ev) => {
    const itemId = ev && ev.notification && ev.notification.extra && ev.notification.extra.itemId;
    if (itemId) window.dispatchEvent(new CustomEvent('lr-open-item', { detail: itemId }));
  });
  App.addListener('backButton', () => {
    window.dispatchEvent(new CustomEvent('lr-back'));
  });
}

window.LRNative = { isNative, init, permissionState, requestPermission, replaceSchedule, sendTest, openUrl, exitApp, voiceSupport, voiceListen, voiceStop };
