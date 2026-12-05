// Regenerate the static, JavaScript-independent CV: node site/tools/make_cv.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROJECTS, CATEGORIES, PUBLICATIONS, PATENTS, REMOTE_CONTRACTS, SKILLS, LINKS } from '../js/data.js';
import { CV, CV_PROJECT_IDS } from '../js/cv-data.js';

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const byId = Object.fromEntries(PROJECTS.map(p => [p.id, p]));
const label = { code: 'Source', site: 'Website', deck: 'Technical deep-dive', video: 'Video', gallery: 'Gallery', dribbble: 'Design work', live: 'Live demo', downloads: 'Downloads', examples: 'Example projects', upstream: 'Upstream project' };
const link = (url, text) => `<a href="${esc(url)}"${/^https?:/.test(url) ? ' target="_blank" rel="noopener"' : ''}>${esc(text)}</a>`;
const projectLinks = p => `<div class="project-links">${Object.entries(p.links || {}).map(([key, url]) => link(url, label[key] || key)).join('')}${link(`index.html#p/${p.id}`, 'Portfolio details')}</div>`;
const bullets = points => `<ul>${points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`;
const heading = (id, eyebrow, title, extra = '') => `<header class="section-heading"><p class="eyebrow">${eyebrow}</p><h2 id="${id}">${title}</h2>${extra}</header>`;
const selectedIds = new Set(CV.highlights.map(p => p.id));
const details = CV_PROJECT_IDS.filter(id => !selectedIds.has(id)).map(id => {
  if (!byId[id]) throw new Error(`CV project not found: ${id}`);
  return byId[id];
});
const nav = [['summary', 'Profile'], ['experience', 'Experience'], ['highlights', 'Engineering projects'], ['skills', 'Skills'], ['projects', 'Project history'], ['contracts', 'Contracts'], ['research', 'Publications'], ['patents', 'Patents'], ['teaching', 'Teaching'], ['education', 'Education']];
const granted = new Set(['202011007492', '331613-001']);
const patentList = records => `<ul class="patent-list">${records.map(p => `<li><span class="record-id">${esc(p.number)}</span><span>${esc(p.title)}</span></li>`).join('')}</ul>`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(CV.name)} · Curriculum Vitae</title>
  <meta name="description" content="Curriculum vitae of Narinder Pal Singh: software engineering, real-time graphics, robotics, simulation, AR/VR, technical art, research and teaching.">
  <meta name="theme-color" content="#07080b">
  <link rel="icon" href="assets/images/favicon.ico">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap">
  <link rel="stylesheet" href="site/css/cv.css?v=cv-geometry-2">
</head>
<body>
  <a class="skip-link" href="#summary">Skip to CV</a>
  <header class="cv-bar">
    <a class="back-link" href="index.html">Narinder Pal Singh <span>Portfolio</span></a>
    <div class="document-actions">
      <button class="button print-button" type="button" id="print-cv" hidden>Print CV</button>
      <a class="button button-accent" href="Narinder-Resume-SDE.pdf" target="_blank" rel="noopener">Résumé (PDF)</a>
    </div>
  </header>
  <div class="cv-layout">
    <nav class="cv-nav" aria-label="CV sections"><p class="eyebrow">Curriculum vitae</p>${nav.map(([id, text]) => `<a href="#${id}">${text}</a>`).join('')}</nav>
    <main id="cv-content">
      <section class="cv-intro" aria-labelledby="summary">
        <p class="eyebrow">Engineering · Graphics · Technical art</p>
        <h1 id="summary">${esc(CV.name)}</h1>
        <p class="headline">${esc(CV.title)}</p>
        <p class="summary">${esc(CV.summary)}</p>
        <div class="contact-links">${link(LINKS.email, 'nsidhubrar@gmail.com')}${link('tel:+919417614705', CV.phone)}${link(LINKS.github, 'GitHub')}${link(LINKS.linkedin, 'LinkedIn')}${link(LINKS.scholar, 'Google Scholar')}${link(LINKS.youtube, 'YouTube')}</div>
      </section>

      <section aria-labelledby="experience">
        ${heading('experience', 'Professional experience', 'From animation production to graphics engineering')}
        <div class="experience-list">${CV.experience.map(r => `<article class="role"><div class="role-heading"><div><h3>${esc(r.role)}</h3><p class="organisation">${esc(r.org)}</p></div><p class="dates">${esc(r.dates)}<span>${esc(r.location)}</span></p></div><p class="context">${esc(r.context)}</p>${bullets(r.points)}</article>`).join('')}</div>
      </section>

      <section aria-labelledby="highlights">
        ${heading('highlights', 'Selected engineering work', 'Rendering engines & developer tools')}
        ${CV.highlights.map(h => { const p = byId[h.id]; if (!p) throw new Error(h.id); return `<article class="highlight"><div class="project-heading"><h3>${esc(p.title)}</h3><p class="stack">${p.stack.map(esc).join(' · ')}</p></div>${bullets(h.points)}${projectLinks(p)}</article>`; }).join('')}
      </section>

      <section aria-labelledby="skills">
        ${heading('skills', 'Technical capabilities', 'Languages, systems & production tools')}
        <dl class="skills-list">${Object.entries(SKILLS).map(([group, items]) => `<div><dt>${esc(group)}</dt><dd>${items.map(esc).join(' · ')}</dd></div>`).join('')}</dl>
      </section>

      <section aria-labelledby="projects">
        ${heading('projects', 'Detailed project history', 'Research, applications & technical art', `<p class="section-note">Project descriptions and individual contributions across education, simulation, games and 3D production. ${link('index.html#map', 'Explore all portfolio projects')}.</p>`)}
        ${Object.entries(CATEGORIES).map(([key, category]) => { const projects = details.filter(p => p.cat === key); if (!projects.length) return ''; return `<div class="project-group"><h3 class="group-heading">${esc(category.label)}</h3>${projects.map(p => `<article class="project-record" id="cv-project-${esc(p.id)}"><h4>${esc(p.title)}</h4><p class="stack">${p.stack.map(esc).join(' · ')}${p.org ? ' · ' + esc(p.org) : ''}</p><p>${esc(p.blurb)}</p>${projectLinks(p)}</article>`).join('')}</div>`; }).join('')}
      </section>

      <section aria-labelledby="contracts">
        ${heading('contracts', 'Independent work', 'Selected contracts')}
        <ul class="contract-list">${REMOTE_CONTRACTS.map(c => `<li><h3>${link(c.url, c.org)}</h3><p>${esc(c.title)}</p><span class="context">${esc(c.location)}</span></li>`).join('')}</ul>
      </section>

      <section aria-labelledby="research">
        ${heading('research', 'Research', 'Publications')}
        <ol class="publication-list">${PUBLICATIONS.map(p => `<li>${link(p.url, p.title)}</li>`).join('')}</ol>
      </section>

      <section aria-labelledby="patents">
        ${heading('patents', 'Innovation', 'Patents & design registrations')}
        <h3 class="subheading">Granted</h3>
        ${patentList(PATENTS.filter(p => granted.has(p.number)))}
        <h3 class="subheading">Patent applications & design registrations</h3>
        ${patentList(PATENTS.filter(p => !granted.has(p.number)))}
      </section>

      <section aria-labelledby="teaching">
        ${heading('teaching', 'Teaching & mentoring', 'Sharing graphics and AR/VR practice')}
        <div class="workshop-list">${CV.workshops.map(w => `<article><p class="dates">${esc(w.dates)}</p><h3>${esc(w.title)}</h3><p class="organisation">${esc(w.org)}</p><p>${esc(w.detail)}</p></article>`).join('')}</div>
        <div class="mentoring"><h3>Mentoring</h3><p>${esc(CV.mentoring)}</p></div>
      </section>

      <section aria-labelledby="education">
        ${heading('education', 'Education', 'Academic background')}
        ${CV.education.map(e => `<article class="education-record"><p class="dates">${esc(e.dates)}</p><h3>${esc(e.degree)}</h3><p class="organisation">${esc(e.institution)}</p>${e.detail ? `<p>${esc(e.detail)}</p>` : ''}</article>`).join('')}
      </section>
      <footer class="cv-footer"><p>${esc(CV.name)} · ${link(LINKS.email, 'nsidhubrar@gmail.com')}</p><div>${link('index.html', 'View portfolio')}${link('Narinder-Resume-SDE.pdf', 'Download résumé (PDF)')}</div></footer>
    </main>
  </div>
  <script src="site/js/cv.js" defer></script>
</body>
</html>
`;
const out = fileURLToPath(new URL('../../cv.html', import.meta.url));
fs.writeFileSync(out, html);
console.log(`Generated cv.html: ${CV.experience.length} roles, ${CV.highlights.length} engineering highlights, ${details.length} detailed projects, ${CV.workshops.length} workshops.`);
