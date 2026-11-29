// Shared result storage on Firebase Realtime Database with Google sign-in.
// Offers the same calls the page makes on its other stores, plus start(setEditor).
// Uses helpers from the page script: GAMES, START, checkNumbers, STORE_KEY.
(() => {
  const SDK = "https://www.gstatic.com/firebasejs/13.3.0/";

  window.createCloudStore = async config => {
    const [appSdk, authSdk, dbSdk] = await Promise.all(
      ["app", "auth", "database"].map(name => import(`${SDK}firebase-${name}.js`)));
    const app = appSdk.initializeApp(config);
    const auth = authSdk.getAuth(app), database = dbSdk.getDatabase(app);
    const at = path => dbSdk.ref(database, path);

    let results = null;        // latest shared results, null until first load
    let editor = false, online = false, busy = false;
    dbSdk.onValue(at(".info/connected"), snap => { online = snap.val() === true; });

    // Writes made offline would stay pending with no answer, so refuse them.
    const write = async action => {
      if (!online) throw { code: "offline" };
      try { await action(); }
      catch (err) {
        throw /permission.denied/i.test(`${err.code} ${err.message}`) ? { code: "invalid_argument" } : err;
      }
    };

    // ----- Sign-in panel -----
    const make = (tag, text) => { const n = document.createElement(tag); if (text) n.textContent = text; return n; };
    const panel = make("section"); panel.className = "draw"; panel.id = "account";
    const who = make("p"); who.id = "who";
    const idLine = make("p"); idLine.id = "userId"; idLine.style.overflowWrap = "anywhere"; idLine.style.userSelect = "all";
    const actions = make("div"); actions.className = "actions";
    const button = id => { const b = make("button"); b.type = "button"; b.id = id; b.style.minHeight = "48px"; b.hidden = true; actions.append(b); return b; };
    const signIn = button("signin"), upload = button("upload"), signOut = button("signout");
    signIn.textContent = "Sign in with Google"; signOut.textContent = "Sign out";
    const note = make("p"); note.id = "accountMsg"; note.setAttribute("role", "status");
    panel.append(make("h2", "Account"), who, idLine, actions, note);
    document.getElementById("entry").before(panel);

    // Valid results kept in this browser by the earlier version of the app.
    const browserResults = () => {
      let data;
      try { data = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return []; }
      return Object.entries(data || {}).filter(([id, d]) => {
        const g = d && GAMES.find(x => x.max === d.game);
        return g && id === `${d.date}-${g.max}` && d.date >= START && Array.isArray(d.numbers) && !checkNumbers(d.numbers, g.max);
      });
    };
    const notYetShared = () => results ? browserResults().filter(([id]) => !results[id]) : [];

    function render() {
      const user = auth.currentUser;
      signIn.hidden = Boolean(user); signOut.hidden = !user;
      who.textContent = !user ? "Anyone can view results. Sign in to add or change them."
        : editor ? `Signed in as ${user.email}. You can add, replace and remove results.`
        : `Signed in as ${user.email}. This account can only view results. To allow editing, add this user ID under "editors" in the Firebase database:`;
      idLine.textContent = user && !editor ? user.uid : "";
      idLine.hidden = !user || editor;
      const count = editor ? notYetShared().length : 0;
      upload.hidden = !count;
      upload.disabled = busy;
      upload.textContent = `Upload ${count} result${count === 1 ? "" : "s"} saved in this browser`;
    }

    signIn.addEventListener("click", async () => {
      note.textContent = "";
      try { await authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider()); }
      catch (err) {
        note.textContent = ({
          "auth/popup-closed-by-user": "Sign-in was cancelled.",
          "auth/cancelled-popup-request": "Sign-in was cancelled.",
          "auth/popup-blocked": "Your browser blocked the sign-in window. Allow pop-ups, then try again.",
          "auth/unauthorized-domain": "This web address is not listed under Authorized domains in Firebase.",
          "auth/operation-not-allowed": "Google sign-in is not enabled in Firebase."
        })[err.code] || "Sign-in failed. Open this page in Chrome or Safari and try again.";
      }
    });
    signOut.addEventListener("click", async () => { note.textContent = ""; await authSdk.signOut(auth); });

    // Adds only draws that have no shared result, so nothing shared is overwritten.
    upload.addEventListener("click", async () => {
      const mine = notYetShared();
      let done = 0, failed = 0;
      busy = true; render(); note.textContent = "Uploading…";
      for (const [id, d] of mine) {
        if (results[id]) continue;   // added from another device meanwhile
        try {
          await write(() => dbSdk.set(at(`results/${id}`), { date: d.date, game: d.game, numbers: d.numbers, savedAt: String(d.savedAt || new Date().toISOString()) }));
          done++;
        } catch { failed++; }
      }
      busy = false; render();
      note.textContent = failed ? `Uploaded ${done}. ${failed} failed. Check your connection and try again.` : `Uploaded ${done}.`;
    });

    function start(setEditor) {
      let stopWatching = null;
      const apply = allowed => {
        const changed = allowed !== editor;
        editor = allowed;
        if (changed) setEditor(allowed);
        render();
      };
      authSdk.onAuthStateChanged(auth, user => {
        if (stopWatching) stopWatching();
        stopWatching = null;
        apply(false);
        if (user) stopWatching = dbSdk.onValue(at(`editors/${user.uid}`), snap => apply(snap.val() === true), () => apply(false));
      });
    }

    const collection = {
      orderBy: () => collection,
      limit: () => collection,
      onSnapshot: (next, fail) => {
        dbSdk.onValue(at("results"), snap => {
          results = snap.val() || {};
          next({ docs: Object.entries(results).map(([id, value]) => ({ id, data: () => value })), metadata: { fromCache: false } });
          render();
        }, fail);
      },
      doc: id => ({
        set: value => write(() => dbSdk.set(at(`results/${id}`), value)),
        delete: () => write(() => dbSdk.remove(at(`results/${id}`)))
      })
    };
    return { collection: () => collection, start };
  };
})();
