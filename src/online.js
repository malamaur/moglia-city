// Moglia Online: multiplayer, chat e voce.
// Si attiva solo quando il gioco è servito dal server di MogliaGTA (server/server.mjs) e il
// giocatore ha fatto l'accesso: su GitHub Pages o aprendo il file a mano il gioco resta single player.
//
// Rete: WebSocket su /ws. Ognuno manda il proprio stato 10 volte al secondo, il server rimanda a
// tutti un'istantanea; qui le posizioni vengono interpolate con ~150 ms di ritardo per essere fluide.
// Voce: WebRTC tra ogni coppia di giocatori (rete a maglia), "premi per parlare" con V.
// Il volume cala con la distanza, ma un minimo si sente sempre.

import { Group } from 'three';

const SEND_EVERY = 0.1, INTERP_DELAY = 150, LABEL_DIST = 300;

export function createOnline(ctx) {
  const { scene, makePerson, animatePerson, makeVehicle, makeLabel, speechBubble, CHARACTERS, t, toast, rng, getAC, isMuted } = ctx;
  const $ = (id) => document.getElementById(id);
  const players = new Map();
  let ws = null, me = null, myId = null, active = false, charIdx = 0, sendT = 0, retry = 0, stopped = false;
  let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  let chatOpen = false, talking = false, held = false, micStream = null, micTrack = null, micAsked = false;
  const R = rng(99);

  // ---------------- accesso ----------------
  async function probe() {
    if (!/^https?:$/.test(location.protocol)) return false;
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!r.ok || !String(r.headers.get('content-type') || '').includes('json')) return false;
      me = await r.json(); if (!me || !me.user) return false;
    } catch (_) { return false; }
    active = true;
    document.body.classList.add('online');
    const bar = $('netbar');
    if (bar) {
      bar.style.display = 'flex';
      $('netname').textContent = t('online.loggedAs', { name: me.nome || me.user });
      showIntroCount(me);
      $('netlogout').addEventListener('click', logout);
      // finché si è nella schermata iniziale si aggiorna chi c'è in paese
      introTimer = setInterval(async () => {
        if (myId) { clearInterval(introTimer); return; }
        try { const r = await fetch('/api/me', { credentials: 'same-origin' }); if (r.ok) showIntroCount(await r.json()); } catch (_) {}
      }, 10000);
    }
    return true;
  }
  let introTimer = null;
  function showIntroCount(info) {
    const el = $('netcount'); if (!el) return;
    const names = (info.giocatori || []).filter(Boolean);
    el.textContent = names.length ? t('online.inTownNames', { n: names.length, names: names.join(', ') }) : t('online.nobody');
  }
  async function logout() {
    stopped = true; try { ws && ws.close(); } catch (_) {}
    try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch (_) {}
    location.href = '/accesso';
  }

  // ---------------- connessione ----------------
  function connect(ci) {
    if (!active) return;
    charIdx = ci; stopped = false;
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => { retry = 0; send({ t: 'hello', char: charIdx }); setStatus(''); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } onMessage(m); };
    ws.onclose = (e) => {
      for (const id of [...players.keys()]) removePlayer(id);
      myId = null; updateCount();
      if (stopped || e.code === 4000 || e.code === 4002) return;
      setStatus(t('online.reconnecting'));
      const wait = Math.min(15000, 1000 * 2 ** retry++);
      setTimeout(async () => {
        // la sessione potrebbe essere scaduta: in quel caso si torna alla pagina di accesso
        try { const r = await fetch('/api/me', { credentials: 'same-origin' }); if (r.status === 401) { location.href = '/accesso'; return; } } catch (_) {}
        if (!stopped) connect(charIdx);
      }, wait);
    };
  }
  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  function setStatus(s) { const el = $('netstatus'); if (!el) return; el.textContent = s; el.style.display = s ? 'block' : 'none'; }
  function updateCount() {
    const n = myId ? players.size + 1 : 0;
    const el = $('netpeople'); if (el) el.textContent = n ? '👥 ' + n + ' ' + t('online.listShort') : '';
    if (listOpen) renderList();
    const who = $('chatwho'); if (who) who.textContent = n ? t('online.whoIs', { names: [me.nome || me.user, ...[...players.values()].map((p) => p.name)].join(', ') }) : '';
  }

  function onMessage(m) {
    switch (m.t) {
      case 'welcome':
        myId = m.id; if (m.iceServers) iceServers = m.iceServers;
        for (const p of m.players) addPlayer(p);
        for (const c of m.chat || []) addChatLine(c.nome, c.m, c.id === myId, true);
        updateCount();
        toast(m.players.length ? t('online.welcomeWith', { n: m.players.length }) : t('online.welcomeAlone'), 3500);
        if (micTrack) send({ t: 'mic', on: true });
        break;
      case 'join': addPlayer(m.p); updateCount(); break;
      case 'leave': removePlayer(m.id); updateCount(); break;
      case 'char': { const p = players.get(m.id); if (p) { p.char = m.char; rebuildPerson(p); } break; }
      case 'mic': { const p = players.get(m.id); if (p) p.mic = m.on; break; }
      case 'snap': {
        const now = performance.now();
        for (const s of m.p) {
          const p = players.get(s[0]); if (!p) continue;
          p.buf.push({ t: now, x: s[1], z: s[2], y: s[3], h: s[4], c: s[5], col: s[6], st: s[7], sp: s[8], tk: s[9] });
          if (p.buf.length > 20) p.buf.shift();
        }
        break;
      }
      case 'chat': {
        addChatLine(m.nome, m.m, m.id === myId);
        const p = players.get(m.id); if (p) bubble(p, m.m);
        break;
      }
      case 'hit': {
        const p = players.get(m.to);
        if (p) p.hitT = 1.1;
        if (m.to === myId && ctx.onHit) ctx.onHit(m.nome || '?');
        break;
      }
      case 'sys': addChatLine(null, m.m); break;
      case 'rtc': onRtc(m.from, m.d); break;
      case 'kick': stopped = true; toast(m.motivo || t('online.kicked'), 8000); setStatus(m.motivo || t('online.kicked')); break;
    }
  }

  // ---------------- giocatori remoti ----------------
  function addPlayer(info) {
    if (players.has(info.id) || info.id === myId) return;
    const p = { id: info.id, name: info.nome || info.user, char: info.char | 0, mic: !!info.mic, buf: [], x: 0, z: 0, y: 0, h: 0, speed: 0, tk: 0, hitT: 0, carType: null, carCol: null, car: null, person: null, seen: false };
    p.anchor = new Group(); scene.add(p.anchor);
    rebuildPerson(p); setLabel(p);
    players.set(p.id, p);
    if (myId && Number(myId) < Number(p.id)) peer(p.id, true); // per ogni coppia offre chi ha l'id più basso
  }
  function rebuildPerson(p) {
    if (p.person) scene.remove(p.person);
    const c = CHARACTERS[p.char] || CHARACTERS[0];
    p.person = makePerson(R, { shirt: c.shirt, pants: c.pants, hair: c.hair, skin: c.skin, longHair: !!c.longHair, coat: false, skirt: false, scale: 1.0 });
    p.person.visible = p.seen && !p.car; scene.add(p.person);
  }
  function setLabel(p) {
    if (p.label) { p.anchor.remove(p.label); p.label.material.map.dispose(); p.label.material.dispose(); }
    p.label = makeLabel((p.tk ? '🔊 ' : '') + p.name, { size: 40, scale: 0.032, bg: p.tk ? 'rgba(30,140,70,0.9)' : 'rgba(255,59,212,0.85)', depthTest: false });
    screenSize(p.label, 0.042); p.label.renderOrder = 9; p.anchor.add(p.label);
  }
  function setCar(p, type, col) {
    if (p.carType === type && p.carCol === col) return;
    if (p.car) { scene.remove(p.car.mesh); p.car = null; }
    p.carType = type; p.carCol = col;
    if (type) {
      p.car = makeVehicle(type, col || '#9a9e9f');
      p.car.mesh.userData.wheels.forEach((w) => { w.rotation.order = 'YXZ'; });
      scene.add(p.car.mesh);
    }
    p.person.visible = p.seen && !p.car;
  }
  function removePlayer(id) {
    const p = players.get(id); if (!p) return;
    scene.remove(p.anchor); scene.remove(p.person); if (p.car) scene.remove(p.car.mesh);
    closePeer(id); players.delete(id);
  }
  function bubble(p, text) {
    if (p.bubble) p.anchor.remove(p.bubble);
    p.bubble = speechBubble(text.length > 60 ? text.slice(0, 57) + '…' : text);
    screenSize(p.bubble, 0.045); p.bubble.center.set(0.5, -0.9); p.anchor.add(p.bubble); p.bubbleT = 5;
  }
  // nomi e fumetti a grandezza fissa sullo schermo, leggibili sia da vicino sia da lontano
  function screenSize(sprite, h) {
    const img = sprite.material.map.image; sprite.material.sizeAttenuation = false;
    sprite.scale.set(h * img.width / img.height, h, 1);
  }
  const lerp = (a, b, k) => a + (b - a) * k;
  const lerpAng = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * k; };

  // ---------------- ciclo ----------------
  function update(dt, local) {
    if (!active || !myId) return;
    sendT -= dt;
    if (sendT <= 0) {
      sendT = SEND_EVERY;
      const c = local.car;
      send({ t: 's', x: local.x, z: local.z, y: local.y, h: c ? c.h : local.h, c: c ? c.type : null, col: c ? c.col : null, st: c ? c.steer : 0, sp: c ? c.vf : local.speed, tk: talking ? 1 : 0 });
    }
    const rt = performance.now() - INTERP_DELAY;
    for (const p of players.values()) {
      const b = p.buf; if (!b.length) continue;
      let a = b[0], z = b[b.length - 1], k = 1;
      if (rt <= b[0].t) { a = z = b[0]; k = 0; }
      else for (let i = 0; i < b.length - 1; i++) if (b[i].t <= rt && b[i + 1].t >= rt) { a = b[i]; z = b[i + 1]; k = (rt - a.t) / Math.max(1, z.t - a.t); break; }
      while (b.length > 2 && b[1].t < rt) b.shift();
      const jump = Math.hypot(z.x - a.x, z.z - a.z) > 40; // teletrasporto (es. KO): niente scivolata
      const px = p.x, pz = p.z;
      p.x = jump ? z.x : lerp(a.x, z.x, k); p.z = jump ? z.z : lerp(a.z, z.z, k); p.y = lerp(a.y, z.y, k); p.h = lerpAng(a.h, z.h, k);
      p.speed = p.seen ? Math.hypot(p.x - px, p.z - pz) / Math.max(dt, 1e-3) : 0; p.seen = true;
      setCar(p, z.c, z.col);
      if (z.tk !== p.tk) { p.tk = z.tk; setLabel(p); }
      if (p.car) {
        const m = p.car.mesh; m.position.set(p.x, p.y, p.z); m.rotation.y = p.h;
        const spin = (z.sp || 0) * dt / 0.36;
        m.userData.wheels.forEach((w, i) => { w.rotation.x += spin / w.scale.x; if (i < 2 && p.carType !== 'trattore') w.rotation.y = z.st || 0; });
        if (m.userData.siren) { const on = Math.floor(performance.now() / 160) % 2; m.userData.siren[0].material.color.set(on ? '#1e6bff' : '#0a1a40'); m.userData.siren[1].material.color.set(on ? '#0a1a40' : '#1e6bff'); }
        p.person.visible = false;
      } else {
        p.person.visible = true; p.person.position.set(p.x, p.y, p.z); p.person.rotation.y = p.h;
        animatePerson(p.person, Math.min(9, p.speed), dt, p.y > 0.15);
        if (p.hitT > 0) { p.hitT = Math.max(0, p.hitT - dt); p.person.rotation.z = Math.sin(performance.now() / 45) * 0.32 * Math.min(1, p.hitT); }
        else p.person.rotation.z = 0;
      }
      const top = p.car ? p.car.spec.height + 1.1 : p.y + 2.25;
      p.anchor.position.set(p.x, p.car ? top : top, p.z);
      const d = Math.hypot(p.x - local.x, p.z - local.z);
      p.label.visible = d < LABEL_DIST;
      if (p.bubble && (p.bubbleT -= dt) <= 0) { p.anchor.remove(p.bubble); p.bubble = null; }
      if (p.gain) p.gain.gain.value = isMuted() ? 0 : Math.max(0.25, Math.min(1, 1 - (d - 15) / 250));
      if (p.audioEl && !p.gain) p.audioEl.volume = isMuted() ? 0 : Math.max(0.25, Math.min(1, 1 - (d - 15) / 250));
    }
    lastLocal = local;
    if (listOpen && (listT -= dt) <= 0) { listT = 0.5; renderList(); }
    const cl = $('chatlog');
    if (cl && !chatOpen) { const nowMs = Date.now(); for (const el of cl.children) el.classList.toggle('old', nowMs - el.dataset.ts > 12000); }
  }
  function eachPlayer(fn) { for (const p of players.values()) if (p.seen) fn(p); }
  function setChar(i) { charIdx = i; send({ t: 'hello', char: i }); }
  function hit(id) { if (id) send({ t: 'hit', to: id }); }

  // ---------------- chi c'è online ----------------
  let listOpen = false, listT = 0, lastLocal = null;
  function toggleList(force) {
    if (!active) return;
    listOpen = force == null ? !listOpen : !!force;
    const el = $('netlist'); if (el) el.style.display = listOpen ? 'block' : 'none';
    if (listOpen) renderList();
  }
  function renderList() {
    const el = $('netlistrows'); if (!el) return;
    const rows = [];
    const char = (i) => (CHARACTERS[i] || CHARACTERS[0]).name;
    rows.push({ name: me.nome || me.user, you: true, char: charIdx, d: -1, car: lastLocal && lastLocal.car, tk: talking });
    for (const p of players.values()) {
      const d = p.seen && lastLocal ? Math.hypot(p.x - lastLocal.x, p.z - lastLocal.z) : Infinity;
      rows.push({ name: p.name, char: p.char, d, car: !!p.car, tk: !!p.tk, mic: p.mic });
    }
    rows.sort((a, b) => a.d - b.d);
    el.textContent = '';
    for (const r of rows) {
      const row = document.createElement('div'); row.className = 'nrow' + (r.you ? ' you' : '');
      const name = document.createElement('b'); name.textContent = r.name + (r.you ? ' (' + t('online.you') + ')' : ''); row.appendChild(name);
      const info = document.createElement('span');
      const dist = r.you ? '' : r.d === Infinity ? '…' : r.d < 1000 ? Math.round(r.d) + ' m' : (r.d / 1000).toFixed(1).replace('.', ',') + ' km';
      info.textContent = [char(r.char), r.car ? '🚗' : '🚶', r.tk ? '🔊' : r.mic ? '🎙️' : '', dist].filter(Boolean).join(' · ');
      row.appendChild(info); el.appendChild(row);
    }
    const h = $('netlisttitle'); if (h) h.textContent = t('online.listTitle', { n: rows.length });
  }
  {
    const np = $('netpeople'); if (np) { np.addEventListener('click', () => toggleList()); np.addEventListener('touchstart', (e) => { e.preventDefault(); toggleList(); }); }
  }

  // ---------------- chat ----------------
  function addChatLine(name, text, mine = false, old = false) {
    const cl = $('chatlog'); if (!cl) return;
    const row = document.createElement('div'); row.className = name ? 'msg' + (mine ? ' mine' : '') : 'msg sys';
    row.dataset.ts = old ? 0 : Date.now();
    if (name) { const b = document.createElement('b'); b.textContent = name + ': '; row.appendChild(b); }
    row.appendChild(document.createTextNode(text));
    cl.appendChild(row);
    while (cl.children.length > 40) cl.removeChild(cl.firstChild);
    cl.scrollTop = cl.scrollHeight;
  }
  function openChat() {
    if (!active || chatOpen) return;
    chatOpen = true; $('chat').classList.add('open');
    if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock();
    const inp = $('chatin'); inp.value = ''; setTimeout(() => inp.focus(), 0);
    $('chatlog').scrollTop = 1e9; updateCount();
  }
  function closeChat() {
    if (!chatOpen) return;
    chatOpen = false; $('chat').classList.remove('open'); $('chatin').blur();
  }
  function wireChat() {
    const form = $('chatform'); if (!form) return;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('chatin').value.trim();
      if (v) send({ t: 'chat', m: v.slice(0, 200) });
      closeChat();
    });
    $('chatin').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeChat(); } e.stopPropagation(); });
    $('chatin').addEventListener('keyup', (e) => e.stopPropagation());
    const bc = $('btnChat'); if (bc) bc.addEventListener('touchstart', (e) => { e.preventDefault(); chatOpen ? closeChat() : openChat(); });
    const bm = $('btnMic');
    if (bm) {
      bm.addEventListener('touchstart', (e) => { e.preventDefault(); pttDown(); });
      bm.addEventListener('touchend', (e) => { e.preventDefault(); pttUp(); });
      bm.addEventListener('touchcancel', () => pttUp());
    }
  }
  wireChat();

  // ---------------- voce ----------------
  const peers = new Map(); // id -> { pc, tr, offerer, pending: [] }
  async function pttDown() {
    if (!active || !myId) return;
    held = true;
    if (!micTrack) {
      if (micAsked) return; micAsked = true;
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(t('online.voiceNeedsHttps'), 4000); micAsked = false; return; }
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        micTrack = micStream.getAudioTracks()[0]; micTrack.enabled = false;
        for (const pr of peers.values()) if (pr.tr) pr.tr.sender.replaceTrack(micTrack).catch(() => {});
        send({ t: 'mic', on: true });
        toast(t('online.micReady'), 3000);
      } catch (_) { toast(t('online.micDenied'), 4000); }
      micAsked = false;
      if (!micTrack || !held) return; // se il tasto è ancora premuto si parla subito
    }
    talking = true; micTrack.enabled = true;
    const vb = $('voicebadge'); if (vb) vb.style.display = 'block';
    const bm = $('btnMic'); if (bm) bm.classList.add('on');
  }
  function pttUp() {
    held = false; talking = false; if (micTrack) micTrack.enabled = false;
    const vb = $('voicebadge'); if (vb) vb.style.display = 'none';
    const bm = $('btnMic'); if (bm) bm.classList.remove('on');
  }
  addEventListener('blur', pttUp);

  function peer(id, offerer) {
    let pr = peers.get(id); if (pr) return pr;
    if (typeof RTCPeerConnection === 'undefined') return null;
    const pc = new RTCPeerConnection({ iceServers });
    pr = { pc, tr: null, offerer, pending: [] }; peers.set(id, pr);
    pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'rtc', to: id, d: { ice: e.candidate.toJSON() } }); };
    pc.ontrack = (e) => attachAudio(id, e.streams[0] || new MediaStream([e.track]));
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' && pr.offerer) { try { pc.restartIce(); } catch (_) {} makeOffer(id, pr); }
    };
    if (offerer) {
      pr.tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
      if (micTrack) pr.tr.sender.replaceTrack(micTrack).catch(() => {});
      makeOffer(id, pr);
    }
    return pr;
  }
  async function makeOffer(id, pr) {
    try { await pr.pc.setLocalDescription(await pr.pc.createOffer()); send({ t: 'rtc', to: id, d: { sdp: pr.pc.localDescription.toJSON() } }); } catch (_) {}
  }
  async function onRtc(from, d) {
    if (!players.has(from)) return;
    const pr = peer(from, false); if (!pr) return;
    const pc = pr.pc;
    try {
      if (d.sdp) {
        await pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') {
          // chi risponde usa il transceiver creato dall'offerta e lo mette in invio e ricezione
          if (!pr.tr) { pr.tr = pc.getTransceivers().find((x) => x.receiver.track.kind === 'audio') || null; if (pr.tr) pr.tr.direction = 'sendrecv'; }
          if (pr.tr && micTrack) await pr.tr.sender.replaceTrack(micTrack);
          await pc.setLocalDescription(await pc.createAnswer());
          send({ t: 'rtc', to: from, d: { sdp: pc.localDescription.toJSON() } });
        }
        for (const c of pr.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      } else if (d.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(d.ice).catch(() => {}); else pr.pending.push(d.ice);
      }
    } catch (_) {}
  }
  function attachAudio(id, stream) {
    const p = players.get(id); if (!p) return;
    if (p.audioEl) { p.audioEl.srcObject = null; p.audioEl.remove(); }
    const el = document.createElement('audio'); el.autoplay = true; el.playsInline = true; el.srcObject = stream;
    document.body.appendChild(el); p.audioEl = el;
    const AC = getAC();
    if (AC && AC.createMediaStreamSource) {
      // Chrome non fa uscire l'audio WebRTC in Web Audio se il flusso non è anche in un <audio>:
      // lo si collega a un elemento muto e il volume (in base alla distanza) lo fa un GainNode
      try {
        el.muted = true;
        const src = AC.createMediaStreamSource(stream); const g = AC.createGain(); g.gain.value = 1;
        src.connect(g).connect(AC.destination); p.gain = g; p.src = src;
      } catch (_) { el.muted = false; p.gain = null; }
    }
    const pl = el.play(); if (pl && pl.catch) pl.catch(() => {});
  }
  function closePeer(id) {
    const pr = peers.get(id); if (pr) { try { pr.pc.close(); } catch (_) {} peers.delete(id); }
    const p = players.get(id);
    if (p) { if (p.audioEl) { p.audioEl.srcObject = null; p.audioEl.remove(); p.audioEl = null; } if (p.src) { try { p.src.disconnect(); } catch (_) {} } p.gain = null; }
  }

  return {
    probe, connect, update, eachPlayer, setChar, hit, openChat, closeChat, pttDown, pttUp, logout, toggleList,
    get listOpen() { return listOpen; },
    get active() { return active; }, get connected() { return !!myId; }, get chatOpen() { return chatOpen; }, get talking() { return talking; }, get micReady() { return !!micTrack; },
    get me() { return me; }, get id() { return myId; }, players, peers,
  };
}
