// スマホ(端末)単体で動かすための簡易データ保存。Claude上のdb機能と同じ呼び出し方で、
// 内容は端末内の localStorage に保存します。
(function () {
  if (window.claude && window.claude.use) return; // Claudeのアーティファクト上では何もしない
  var KEY = 'lr_store_v1';
  var store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { store = {}; }
  var docListeners = {};
  var collListeners = {};
  var saveTimer = null;

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { console.error('保存に失敗', e); }
    }, 50);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function deepFreeze(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.getOwnPropertyNames(o).forEach(function (k) { deepFreeze(o[k]); });
      Object.freeze(o);
    }
    return o;
  }
  function snapFor(path) {
    var exists = Object.prototype.hasOwnProperty.call(store, path);
    var data = exists ? deepFreeze(clone(store[path])) : undefined;
    return { id: path.split('/').pop(), exists: exists, data: function () { return data; }, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function directChildren(path) {
    return Object.keys(store).filter(function (p) {
      return p.indexOf(path + '/') === 0 && p.slice(path.length + 1).indexOf('/') === -1;
    });
  }
  function fireColl(path) {
    var docs = directChildren(path).map(snapFor);
    (collListeners[path] || []).slice().forEach(function (fn) {
      fn({ docs: docs, size: docs.length, empty: docs.length === 0, docChanges: function () { return []; }, metadata: { fromCache: false, hasPendingWrites: false } });
    });
  }
  function fireDoc(path) {
    (docListeners[path] || []).slice().forEach(function (fn) { fn(snapFor(path)); });
    var parent = path.split('/').slice(0, -1).join('/');
    if (collListeners[parent]) fireColl(parent);
  }
  function docRef(path) {
    return {
      id: path.split('/').pop(), path: path,
      get: function () { return Promise.resolve(snapFor(path)); },
      set: function (data) { store[path] = clone(data); persist(); setTimeout(function () { fireDoc(path); }, 0); return Promise.resolve(); },
      update: function (data) { store[path] = Object.assign({}, store[path] || {}, clone(data)); persist(); setTimeout(function () { fireDoc(path); }, 0); return Promise.resolve(); },
      delete: function () { delete store[path]; persist(); setTimeout(function () { fireDoc(path); }, 0); return Promise.resolve(); },
      onSnapshot: function (next) {
        (docListeners[path] = docListeners[path] || []).push(next);
        setTimeout(function () { next(snapFor(path)); }, 0);
        return function () { var i = (docListeners[path] || []).indexOf(next); if (i >= 0) docListeners[path].splice(i, 1); };
      },
      collection: function (sub) { return collRef(path + '/' + sub); }
    };
  }
  function collRef(path) {
    return {
      path: path,
      doc: function (id) { return docRef(path + '/' + (id || ('auto' + Math.random().toString(36).slice(2)))); },
      add: function (data) { var ref = collRef(path).doc(); return ref.set(data).then(function () { return ref; }); },
      get: function () { var docs = directChildren(path).map(snapFor); return Promise.resolve({ docs: docs, size: docs.length, empty: docs.length === 0 }); },
      onSnapshot: function (next) {
        (collListeners[path] = collListeners[path] || []).push(next);
        setTimeout(function () { fireColl(path); }, 0);
        return function () { var i = (collListeners[path] || []).indexOf(next); if (i >= 0) collListeners[path].splice(i, 1); };
      }
    };
  }

  var localDb = { doc: docRef, collection: collRef };
  window.__LR_LOCAL = true;
  window.claude = {
    use: function (name) { return Promise.resolve(name === 'db' ? localDb : null); }
  };
})();
