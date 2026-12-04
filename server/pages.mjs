// Pagina di accesso: "Entra" con username e password, oppure "Richiedi accesso".
export function loginPage({ title = 'Moglia City' } = {}) {
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Accesso · ${esc(title)}</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;min-height:100%;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#fff;background:#1b2430}
  body{display:flex;align-items:center;justify-content:center;padding:24px 14px;min-height:100vh;
    background:radial-gradient(1200px 600px at 20% 0%,#2c3a4d 0%,transparent 60%),linear-gradient(180deg,#1b2430,#0f141b)}
  .card{width:100%;max-width:420px;background:rgba(18,22,28,.9);border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:28px 28px 22px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
  h1{margin:0;font-size:38px;line-height:1;letter-spacing:-.02em;font-weight:900}
  h1 span{color:#ffb020}
  .sub{opacity:.7;margin:6px 0 18px;font-size:14px}
  .tabs{display:flex;gap:6px;background:rgba(255,255,255,.06);padding:4px;border-radius:12px;margin-bottom:18px}
  .tabs button{flex:1;padding:9px;border:0;border-radius:9px;background:transparent;color:#fff;font-weight:700;font-size:14px;cursor:pointer;opacity:.7}
  .tabs button.sel{background:#2c3440;opacity:1}
  label{display:block;font-size:13px;font-weight:600;margin:12px 0 5px;opacity:.85}
  input,textarea{width:100%;padding:11px 12px;border-radius:10px;border:1px solid #4a5464;background:#232b36;color:#fff;font:inherit;font-size:15px}
  input:focus,textarea:focus{outline:2px solid #ffb020;outline-offset:0;border-color:transparent}
  textarea{min-height:74px;resize:vertical}
  .go{width:100%;margin-top:18px;padding:13px;border:0;border-radius:12px;background:#ffb020;color:#1a1200;font-weight:800;font-size:17px;cursor:pointer}
  .go:disabled{opacity:.6;cursor:wait}
  .msg{margin-top:12px;font-size:14px;min-height:20px}
  .msg.err{color:#ff8a7a}.msg.ok{color:#9dffb4}
  .hp{position:absolute;left:-9999px}
  .note{font-size:12px;opacity:.55;margin-top:14px;line-height:1.45}
  form[hidden]{display:none}
</style>
</head>
<body>
<div class="card">
  <h1>Moglia <span>City</span></h1>
  <div class="sub">Il mini open world nelle vie vere di Moglia, ora in multiplayer.</div>
  <div class="tabs" role="tablist">
    <button type="button" id="tLogin" class="sel" role="tab" aria-selected="true">Entra</button>
    <button type="button" id="tReq" role="tab" aria-selected="false">Richiedi accesso</button>
  </div>

  <form id="fLogin" autocomplete="on">
    <label for="u">Username</label>
    <input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
    <label for="p">Password</label>
    <input id="p" name="password" type="password" autocomplete="current-password" required>
    <button class="go" type="submit">Entra in paese</button>
    <div class="msg" id="mLogin" role="status"></div>
  </form>

  <form id="fReq" hidden>
    <label for="rn">Nome e cognome</label>
    <input id="rn" name="nome" maxlength="80" required autocomplete="name">
    <label for="re">Email</label>
    <input id="re" name="email" type="email" maxlength="120" required autocomplete="email">
    <label for="ru">Username che vorresti (facoltativo)</label>
    <input id="ru" name="username" maxlength="24" autocapitalize="none" spellcheck="false" placeholder="es. luca.moglia">
    <label for="rm">Chi sei? (facoltativo)</label>
    <textarea id="rm" name="messaggio" maxlength="600" placeholder="Due righe per farti riconoscere"></textarea>
    <input class="hp" name="sito" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="go" type="submit">Invia la richiesta</button>
    <div class="msg" id="mReq" role="status"></div>
    <div class="note">Le credenziali le crea e le consegna a mano chi gestisce il gioco. Il tuo nome e la tua email servono solo per questo.</div>
  </form>
</div>
<script>
(function(){
  var $=function(i){return document.getElementById(i)};
  function tab(req){
    $('fLogin').hidden=req; $('fReq').hidden=!req;
    $('tLogin').classList.toggle('sel',!req); $('tReq').classList.toggle('sel',req);
    $('tLogin').setAttribute('aria-selected',String(!req)); $('tReq').setAttribute('aria-selected',String(req));
    (req?$('rn'):$('u')).focus();
  }
  $('tLogin').onclick=function(){tab(false)}; $('tReq').onclick=function(){tab(true)};
  if(location.hash==='#richiesta') tab(true);
  function send(url,body,btn,out,ok){
    btn.disabled=true; out.className='msg'; out.textContent='';
    fetch(url,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)})
      .then(function(r){return r.json().catch(function(){return {}}).then(function(j){return {r:r,j:j}})})
      .then(function(x){ if(x.r.ok){ok(x.j)} else {out.className='msg err'; out.textContent=x.j.errore||'Qualcosa è andato storto, riprova.'} })
      .catch(function(){out.className='msg err'; out.textContent='Il server non risponde, riprova tra poco.'})
      .then(function(){btn.disabled=false});
  }
  $('fLogin').onsubmit=function(e){ e.preventDefault(); var f=e.target;
    send('/api/login',{username:f.username.value,password:f.password.value},f.querySelector('.go'),$('mLogin'),function(){
      $('mLogin').className='msg ok'; $('mLogin').textContent='Benvenuto! Carico il paese…';
      var next=new URLSearchParams(location.search).get('next'); location.href=(next&&next.charAt(0)==='/'&&next.charAt(1)!=='/')?next:'/';
    });
  };
  $('fReq').onsubmit=function(e){ e.preventDefault(); var f=e.target;
    send('/api/richiesta',{nome:f.nome.value,email:f.email.value,username:f.username.value,messaggio:f.messaggio.value,sito:f.sito.value},f.querySelector('.go'),$('mReq'),function(){
      f.reset(); $('mReq').className='msg ok'; $('mReq').textContent='Richiesta inviata. Riceverai username e password da chi gestisce il gioco.';
    });
  };
})();
</script>
</body>
</html>`;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
