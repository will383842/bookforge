// Génère avancement.html depuis fiches.json (+ état des PR via gh). Usage : node generer.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const DIR = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(DIR, 'fiches.json'), 'utf8'));
const cf = join(DIR, 'pr-cache.json');
const cache = existsSync(cf) ? JSON.parse(readFileSync(cf, 'utf8')) : {};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const toutes = data.lots.flatMap((l) => l.fiches);
for (const f of toutes.filter((x) => x.pr && x.repo)) {
  const k = f.repo + '#' + f.pr;
  try {
    const o = execFileSync('gh', ['pr', 'view', String(f.pr), '--repo', 'will383842/' + f.repo, '--json', 'state,mergedAt,isDraft'], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
    cache[k] = JSON.parse(o);
  } catch { console.warn('PR', k, 'illisible : dernière valeur gardée'); }
  if (cache[k]?.state === 'MERGED') f.statut = 'fait';
}
writeFileSync(cf, JSON.stringify(cache, null, 2));
const STAT = { attend: 'Attend ta réponse', fait: 'Fait', en_cours: 'En cours', en_audit: 'En relecture / CI', a_faire: 'À faire', bloque: 'Bloquée' };
const CLS = { attend: 'alerte-t', fait: 'ok', en_cours: 'cours', en_audit: 'cours', a_faire: 'zero', bloque: 'alerte-t' };
const n = (s) => toutes.filter((f) => f.statut === s).length;
const T = toutes.length, F = n('fait');
const P = toutes.reduce((a, f) => a + (f.poids || 1), 0);
const PF = toutes.filter((f) => f.statut === 'fait').reduce((a, f) => a + (f.poids || 1), 0);
const pct = Math.round((1000 * PF) / P) / 10;
const pts = (s) => toutes.filter((f) => f.statut === s).reduce((a, f) => a + (f.poids || 1), 0);
const PA = pts('en_audit'), PC = pts('en_cours');
const pctEcrit = Math.round((1000 * (PF + PA)) / P) / 10;
// Évolution dans le temps : un relevé est ajouté à fiches.json chaque fois que les chiffres changent.
const hf = join(DIR, 'historique.json');
const historique = existsSync(hf) ? JSON.parse(readFileSync(hf, 'utf8')) : [];
const dern = historique[historique.length - 1];
if (!dern || dern.fait !== F || dern.total !== T || dern.pf !== PF || dern.p !== P) {
  const d = new Date(Date.now() + 3600e3).toISOString();
  historique.push({ le: d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16), fait: F, total: T, pf: PF, p: P });
  writeFileSync(hf, JSON.stringify(historique, null, 1));
}
const evolutionHtml = historique.map((h, i) => {
  const pc = Math.round((1000 * h.pf) / h.p) / 10, av = historique[i - 1];
  const note = av && h.p > av.p ? `+${h.p - av.p} points de travail découverts` : '';
  return `<tr><td>${esc(h.le)}</td><td class="num">${h.fait} / ${h.total}</td><td class="num">${h.pf} / ${h.p}</td><td class="barre"><div class="b cours" style="width:${Math.max(pc, 3)}%"></div></td><td class="num">${pc} %</td><td>${esc(note)}</td></tr>`;
}).join('');
const pctLance = Math.round((1000 * (PF + PA + PC)) / P) / 10;
// Fin prévue : estimation à partir de la vitesse moyenne depuis le 8 novembre (recalculée à chaque relevé, pas une promesse).
const jours = Math.max((Date.now() - Date.parse('2026-11-08T08:00:00Z')) / 864e5, 1);
const vitesse = PF / jours;
const restant = P - PF;
const dateMaxFiches = toutes.filter((f) => f.statut !== 'fait').map((f) => f.date_prevue).filter(Boolean).sort().pop();
const finVitesse = restant <= 0 ? null : new Date(Date.now() + (restant / Math.max(vitesse, 0.5)) * 864e5);
const finMax = finVitesse && dateMaxFiches && new Date(dateMaxFiches + 'T12:00:00Z') > finVitesse ? new Date(dateMaxFiches + 'T12:00:00Z') : finVitesse;
const finPrevue = restant <= 0 ? 'terminé' : 'À mesurer';
const _ancienneFinPrevue = restant <= 0 ? 'terminé' : new Date(Date.now() + (restant / Math.max(vitesse, 0.5)) * 864e5).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
const prsSuivies = toutes.filter((f) => f.pr && f.repo).map((f) => cache[f.repo + '#' + f.pr]).filter(Boolean);
const prFus = prsSuivies.filter((c) => c.state === 'MERGED').length;
const prOuv = prsSuivies.filter((c) => c.state === 'OPEN').length;
const parJour = {};
for (const c of prsSuivies.filter((c) => c.mergedAt)) { const j = c.mergedAt.slice(0, 10); parJour[j] = (parJour[j] || 0) + 1; }
const vitesseHtml = Object.keys(parJour).sort().map((j) => `<tr><td>${j.split('-').reverse().join('/')}</td><td class="num">${parJour[j]}</td></tr>`).join('');
const maintenant = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' });
const prT = (f) => {
  if (!f.pr) return '';
  const c = cache[f.repo + '#' + f.pr];
  const e = c ? (c.state === 'MERGED' ? 'fusionnée' : c.isDraft ? 'brouillon' : 'ouverte') : '';
  return `<span class="leg">PR #${f.pr} ${e} (${esc(f.repo)})</span>`;
};
const lot = (l) => {
  const pt = l.fiches.reduce((a, f) => a + (f.poids || 1), 0);
  const pf = l.fiches.filter((f) => f.statut === 'fait').reduce((a, f) => a + (f.poids || 1), 0);
  const p = Math.round((100 * pf) / pt);
  return `<tr><td>${esc(l.nom)}</td><td class="num">${pf} / ${pt} pts</td><td class="barre"><div class="b ${p === 100 ? '' : p ? 'cours' : 'zero'}" style="width:${Math.max(p, 3)}%"></div></td><td class="num">${p} %</td><td class="num">${finLot(l)}</td></tr>`;
};
const fr = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const dateDe = (f) => {
  const c = f.pr && f.repo ? cache[f.repo + '#' + f.pr] : null;
  if (f.statut === 'fait') { const j = (c && c.mergedAt) || f.date_fait; return j ? `<b class="ok">Terminée le ${fr(j)}</b>` : ''; }
  return f.date_prevue ? `<b class="cours">Prévue le ${fr(f.date_prevue)}</b> <span class="leg">(estimation)</span>` : '<span class="leg">Date : après l’étape 1</span>';
};
const finLot = (l) => { const ds = l.fiches.filter((f) => f.statut !== 'fait').map((f) => f.date_prevue).filter(Boolean).sort(); return ds.length ? fr(ds[ds.length - 1]) : (l.fiches.every((f) => f.statut === 'fait') ? 'terminé' : 'à mesurer'); };
const carte = (f) => `<div class="fiche ${CLS[f.statut]}-b"><div class="tete"><b>${esc(f.id)}</b> ${esc(f.titre)} <span class="etat ${CLS[f.statut]}">${STAT[f.statut]}</span> · ${dateDe(f)}</div>
<p><b>Concrètement :</b> ${esc(f.concretement)}</p>${f.pourquoi ? `<p><b>Pourquoi :</b> ${esc(f.pourquoi)}</p>` : ''}
<p class="leg">Taille : ${f.poids || 1} pt · Dépend de : ${esc(f.dep) || 'rien'} · Qui : ${esc(f.qui)} ${prT(f)}</p></div>`;
const det = data.lots.map((l) => `<h3>${esc(l.nom)}</h3>${l.fiches.map(carte).join('')}`).join('');
const ul = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const css = `:root{--fond:#f6f4ef;--carte:#fff;--texte:#26231f;--doux:#6a645c;--trait:#e3ded4;--ok:#2d7a4f;--cours:#b8680f;--zero:#a59d91;--alerte:#a63a1b;--barre:#ebe6db}
@media (prefers-color-scheme:dark){:root{--fond:#1b1917;--carte:#25221f;--texte:#ece7df;--doux:#a8a094;--trait:#3a3631;--ok:#59b883;--cours:#e09a45;--zero:#7d766b;--alerte:#e2765a;--barre:#34302b}}
*{box-sizing:border-box}body{margin:0;background:var(--fond);color:var(--texte);font:15px/1.5 system-ui,"Segoe UI",Arial,sans-serif;padding:24px max(16px,env(safe-area-inset-left))}
main{max-width:1000px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:30px 0 10px}h3{font-size:15px;margin:22px 0 8px}p{margin:4px 0}
.sous,.leg{color:var(--doux)}.sous{margin:0 0 18px}.leg{font-size:13px}.grille{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.carte{background:var(--carte);border:1px solid var(--trait);border-radius:10px;padding:14px 16px}.gros{font-size:36px;font-weight:600;line-height:1.1}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--trait)}th{font-size:12px;color:var(--doux)}
.num{text-align:right;white-space:nowrap}.tab{overflow-x:auto}.barre{width:30%;min-width:90px;background:linear-gradient(var(--barre),var(--barre)) center/100% 10px no-repeat}.b{height:10px;border-radius:5px;background:var(--ok)}.b.cours{background:var(--cours)}.b.zero{background:var(--zero)}
.fiche{background:var(--carte);border:1px solid var(--trait);border-left:5px solid var(--zero);border-radius:10px;padding:10px 14px;margin:8px 0}.ok-b{border-left-color:var(--ok)}.cours-b{border-left-color:var(--cours)}
.etat{font-size:12px;font-weight:600;margin-left:6px}.ok{color:var(--ok)}.cours{color:var(--cours)}.zero{color:var(--zero)}.alerte-t{color:var(--alerte)}.alerte{border-left:4px solid var(--alerte)}ul{margin:6px 0;padding-left:20px}`;
const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="refresh" content="300"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Avancement de BookForge</title><style>${css}</style></head><body><main>
<h1>Avancement de BookForge</h1><p class="sous">Relevé du ${esc(maintenant)} (heure de Paris). Fiches : fiches.json, mis à jour le ${esc(data.maj)} ; état des PR lu sur GitHub. La page se recharge toute seule.</p>
<div class="grille">
<div class="carte"><div class="leg">Terminé : fusionné dans le code (selon l'effort)</div><div class="gros">${pct} %</div><div class="leg">${PF} points sur ${P}</div></div>
<div class="carte"><div class="leg">Code écrit : terminé + en relecture ou en attente du contrôle GitHub</div><div class="gros">${pctEcrit} %</div><div class="leg">${PF + PA} points sur ${P} · ${pctLance} % en comptant ce qui est en cours d'écriture</div></div>
<div class="carte"><div class="leg">Fin prévue (estimation)</div><div class="gros">${finPrevue}</div><div class="leg">après l'étape 1</div></div>
<div class="carte"><div class="leg">Fiches faites</div><div class="gros">${F} / ${T}</div></div>
<div class="carte"><div class="leg">En cours</div><div class="gros">${n('en_audit') + n('en_cours')}</div><div class="leg">auteur, relecture, correction</div></div>
<div class="carte"><div class="leg">PR fusionnées / ouvertes</div><div class="gros">${prFus} / ${prOuv}</div><div class="leg">sur ${prsSuivies.length} PR suivies</div></div></div>
<div class="carte" style="margin-top:12px"><b>Comment lire ce pourcentage ?</b><p>${esc(data.explication_pourcentage)}</p></div>
<h2>Évolution dans le temps</h2><div class="carte tab"><table><tr><th>Relevé</th><th class="num">Fiches faites / total</th><th class="num">Effort fait / total</th><th>Avancement</th><th class="num">%</th><th>Pourquoi le total change</th></tr>${evolutionHtml}</table><p class="leg" style="padding:6px">Le pourcentage peut baisser quand du travail est découvert et ajouté au total : regardez aussi la colonne « fiches faites », qui ne fait que monter.</p></div>
<h2>Par version (étape par étape)</h2><div class="carte tab"><table><tr><th>Version / étape</th><th class="num">Points</th><th>Avancement</th><th class="num">%</th><th class="num">Fin prévue</th></tr>${data.lots.map(lot).join('')}</table><p class="leg" style="padding:6px">${esc(data.note_dates || '')}</p></div>
<h2>Vitesse : PR fusionnées par jour</h2><div class="carte tab"><table><tr><th>Jour</th><th class="num">PR fusionnées</th></tr>${vitesseHtml || '<tr><td colspan="2">Aucune encore.</td></tr>'}</table></div>
<h2>Chaque fiche en détail</h2>${det}
<h2>Ce que j'attends de Williams</h2><div class="carte alerte">${ul(data.attendu_williams)}</div>
<h2>Décisions déjà prises</h2><div class="carte">${ul(data.decisions)}</div>
</main></body></html>`;
writeFileSync(join(DIR, 'avancement.html'), html);
console.log('fiches', F, '/', T, '— effort', PF, '/', P, '=', pct, '%');
