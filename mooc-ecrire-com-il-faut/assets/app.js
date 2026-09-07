// Atelier d'écriture professionnelle — logique élève (identification, rédaction, correction auto)
(function(){
"use strict";

// ── Config Supabase (même projet que Socle 300 / 300profs) ──
const SB_URL = 'https://ermsdwfjoawbmdhrjcjq.supabase.co';
const SB_KEY = 'sb_publishable_fSbUoc1Sxo-gdHvTgw9CxQ_ZYq2V-Uj';
let sb = null;
try {
  if (window.supabase && window.supabase.createClient) {
    sb = window.supabase.createClient(SB_URL, SB_KEY);
  }
} catch (e) { sb = null; }

let studentId = localStorage.getItem('s300_sid') || null;
let studentPseudo = localStorage.getItem('s300_pseudo') || null;

// ── Modale d'identification (pseudo + code classe) ──
function ensureModal(){
  if (document.getElementById('ecr-modal-bg')) return;
  const bg = document.createElement('div');
  bg.id = 'ecr-modal-bg';
  bg.className = 'ecr-modal-bg';
  bg.innerHTML = `
    <div class="ecr-modal">
      <h3>Qui rédige ?</h3>
      <p class="ecr-modal__note">Le même pseudo et le même code classe que pour les autres MOOCs (Socle 300, etc.) — c'est ce qui fait de vous le même compte toute l'année.</p>
      <label>Pseudo<input type="text" id="ecr-m-pseudo" autocomplete="off"></label>
      <label>Code classe<input type="text" id="ecr-m-code" autocomplete="off" style="text-transform:uppercase"></label>
      <p class="ecr-modal__error" id="ecr-m-error"></p>
      <div class="ecr-modal__actions">
        <button type="button" class="ecr-btn" onclick="window.ecrCloseIdModal()">Plus tard</button>
        <button type="button" class="ecr-btn ecr-btn--primary" onclick="window.ecrValidateId()">Valider</button>
      </div>
    </div>`;
  document.body.appendChild(bg);
}

function openIdModal(){
  ensureModal();
  document.getElementById('ecr-modal-bg').style.display = 'flex';
  const p = document.getElementById('ecr-m-pseudo');
  if (studentPseudo) p.value = studentPseudo;
  setTimeout(function(){ p.focus(); }, 50);
}
function closeIdModal(){
  const bg = document.getElementById('ecr-modal-bg');
  if (bg) bg.style.display = 'none';
}

async function validateId(){
  const pseudo = document.getElementById('ecr-m-pseudo').value.trim();
  const code = document.getElementById('ecr-m-code').value.trim().toUpperCase();
  const err = document.getElementById('ecr-m-error');
  err.textContent = '';
  if (!sb){ err.textContent = 'Connexion indisponible pour le moment. Réessayez plus tard.'; return; }
  if (!pseudo){ err.textContent = 'Choisis un pseudo.'; return; }
  if (!code){ err.textContent = 'Saisis le code classe donné par ton prof.'; return; }
  const { data: cls, error: clsErr } = await sb.from('classes').select('id').eq('code', code).single();
  if (clsErr || !cls){ err.textContent = 'Code classe introuvable. Vérifie avec ton prof.'; return; }
  let sid = null;
  const { data: existing } = await sb.from('students').select('id').eq('class_id', cls.id).eq('pseudo', pseudo).maybeSingle();
  if (existing){
    sid = existing.id;
  } else {
    const { error: cErr } = await sb.from('students').insert({ class_id: cls.id, pseudo: pseudo });
    if (cErr){ err.textContent = 'Erreur de création du profil. Réessaie.'; return; }
    const { data: created } = await sb.from('students').select('id').eq('class_id', cls.id).eq('pseudo', pseudo).maybeSingle();
    if (!created){ err.textContent = 'Profil créé mais introuvable. Réessaie.'; return; }
    sid = created.id;
  }
  studentId = sid;
  studentPseudo = pseudo;
  localStorage.setItem('s300_sid', sid);
  localStorage.setItem('s300_pseudo', pseudo);
  localStorage.setItem('s300_code', code);
  closeIdModal();
  updateIdBar();
  if (window.ECR_SEANCE !== null && window.ECR_SEANCE !== undefined){
    await syncLocalDraftIfAny(window.ECR_SEANCE);
    await loadReponse(window.ECR_SEANCE);
  }
}

function updateIdBar(){
  const bar = document.getElementById('ecr-idbar-text');
  const btn = document.getElementById('ecr-idbar-btn');
  const logoutBtn = document.getElementById('ecr-idbar-logout');
  if (!bar) return;
  if (!sb){
    bar.textContent = "Connexion indisponible pour le moment — votre texte reste enregistré dans ce navigateur.";
    if (btn) btn.style.display = 'none';
    if (logoutBtn) logoutBtn.hidden = true;
    return;
  }
  if (btn) btn.style.display = '';
  if (studentId && studentPseudo){
    bar.textContent = 'Identifié(e) comme ' + studentPseudo;
    if (btn) btn.textContent = 'Changer';
    if (logoutBtn) logoutBtn.hidden = false;
  } else {
    bar.textContent = "Vous n'êtes pas identifié(e) — votre brouillon reste local jusqu'à ce que vous vous identifiiez.";
    if (btn) btn.textContent = "S'identifier";
    if (logoutBtn) logoutBtn.hidden = true;
  }
}

// ── Déconnexion (utile sur poste partagé, ou pour changer d'identifiant) ──
function logout(){
  try {
    localStorage.removeItem('s300_sid');
    localStorage.removeItem('s300_pseudo');
    localStorage.removeItem('s300_code');
  } catch(e){}
  studentId = null;
  studentPseudo = null;
  updateIdBar();
  const ta = document.getElementById('ecr-texte');
  if (ta){
    ta.value = '';
    updateCount();
  }
  const fb = document.getElementById('ecr-feedback');
  if (fb){ fb.hidden = true; fb.innerHTML = ''; }
  const st = document.getElementById('ecr-status');
  if (st) st.textContent = '';
}

// ── Brouillon local (avant identification / filet de sécurité) ──
function draftKey(n){ return 'ecr_draft_' + n; }
function saveLocalDraft(n, texte){
  try { localStorage.setItem(draftKey(n), texte); } catch(e){}
}
function loadLocalDraft(n){
  try { return localStorage.getItem(draftKey(n)) || ''; } catch(e){ return ''; }
}
async function syncLocalDraftIfAny(n){
  const local = loadLocalDraft(n);
  if (!local || !studentId || !sb) return;
  await sb.from('ecriture_reponses').upsert({
    student_id: studentId, seance_id: n, texte: local, statut: 'brouillon', updated_at: new Date().toISOString()
  }, { onConflict: 'student_id,seance_id' });
}

// ── Chargement / sauvegarde de la réponse d'une séance ──
async function loadReponse(n){
  const ta = document.getElementById('ecr-texte');
  if (!ta) return;
  if (studentId && sb){
    const { data } = await sb.from('ecriture_reponses').select('*').eq('student_id', studentId).eq('seance_id', n).maybeSingle();
    if (data && data.texte){
      ta.value = data.texte;
      setStatus(data.statut, data.updated_at, data.nb_erreurs);
      updateCount();
      return;
    }
  }
  const local = loadLocalDraft(n);
  if (local) { ta.value = local; updateCount(); }
}

function setStatus(statut, updatedAt, nbErreurs){
  const el = document.getElementById('ecr-status');
  if (!el) return;
  const d = updatedAt ? new Date(updatedAt) : null;
  const heure = d ? d.toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
  let txt = statut === 'rendu' ? 'Rendu' : 'Brouillon enregistré';
  if (heure) txt += ' — ' + heure;
  if (typeof nbErreurs === 'number') txt += ' — ' + nbErreurs + (nbErreurs > 1 ? ' alertes orthographe/grammaire' : ' alerte orthographe/grammaire');
  el.textContent = txt;
}

async function ecrSave(n, statut){
  const ta = document.getElementById('ecr-texte');
  const texte = ta ? ta.value : '';
  saveLocalDraft(n, texte);
  if (!sb){
    const el = document.getElementById('ecr-status');
    if (el) el.textContent = 'Enregistré dans ce navigateur (connexion indisponible pour synchroniser).';
    return;
  }
  if (!studentId){ openIdModal(); return; }
  const { error } = await sb.from('ecriture_reponses').upsert({
    student_id: studentId, seance_id: n, texte: texte, statut: statut, updated_at: new Date().toISOString()
  }, { onConflict: 'student_id,seance_id' });
  if (error){
    setStatus('erreur', null);
    document.getElementById('ecr-status').textContent = "Erreur d'enregistrement — réessayez.";
    return;
  }
  setStatus(statut, new Date().toISOString());
}

async function ecrCheck(n){
  const ta = document.getElementById('ecr-texte');
  const fb = document.getElementById('ecr-feedback');
  if (!ta || !ta.value.trim()) return;
  fb.hidden = false;
  fb.innerHTML = '<p class="ecr-feedback__loading">Vérification en cours…</p>';
  let matches = [];
  try {
    const res = await fetch('https://api.languagetool.org/v2/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ text: ta.value, language: 'fr' })
    });
    const json = await res.json();
    matches = json.matches || [];
  } catch (e){
    fb.innerHTML = '<p class="ecr-feedback__error">Vérification indisponible pour le moment (hors-ligne ?). Réessayez dans un instant.</p>';
    return;
  }
  if (matches.length === 0){
    fb.innerHTML = '<p class="ecr-feedback__ok">Aucune alerte orthographe/grammaire — bien joué.</p>';
  } else {
    const items = matches.slice(0, 20).map(function(m){
      const ctx = m.context && m.context.text ? m.context.text : '';
      return '<li><strong>' + m.message.replace(/</g,'&lt;') + '</strong>' + (ctx ? '<br><span class="ecr-ctx">…' + ctx.replace(/</g,'&lt;') + '…</span>' : '') + '</li>';
    }).join('');
    fb.innerHTML = '<p class="ecr-feedback__count">' + matches.length + (matches.length > 1 ? ' alertes trouvées' : ' alerte trouvée') + (matches.length > 20 ? ' (20 premières affichées)' : '') + '</p><ul class="ecr-feedback__list">' + items + '</ul>';
  }
  saveLocalDraft(n, ta.value);
  if (studentId && sb){
    await sb.from('ecriture_reponses').upsert({
      student_id: studentId, seance_id: n, texte: ta.value, nb_erreurs: matches.length,
      correction: matches.slice(0, 50), statut: 'brouillon', updated_at: new Date().toISOString()
    }, { onConflict: 'student_id,seance_id' });
    setStatus('brouillon', new Date().toISOString(), matches.length);
  }
}

function updateCount(){
  const ta = document.getElementById('ecr-texte');
  const c = document.getElementById('ecr-count');
  if (!ta || !c) return;
  const words = ta.value.trim().length ? ta.value.trim().split(/\s+/).length : 0;
  c.textContent = words + (words > 1 ? ' mots' : ' mot');
}

// ── Init ──
function init(){
  updateIdBar();
  const ta = document.getElementById('ecr-texte');
  if (ta){
    const n = window.ECR_SEANCE;
    loadReponse(n);
    ta.addEventListener('input', function(){
      updateCount();
      saveLocalDraft(n, ta.value);
    });
  }
}

window.ecrOpenIdModal = openIdModal;
window.ecrCloseIdModal = closeIdModal;
window.ecrValidateId = validateId;
window.ecrSave = ecrSave;
window.ecrCheck = ecrCheck;
window.ecrLogout = logout;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
})();
