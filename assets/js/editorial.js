/* Presentation only: existing CMS initialization and operational handlers own data. */
document.addEventListener('DOMContentLoaded', () => {
  const groups = [...document.querySelectorAll('.nav-group')];
  groups.forEach(group => group.addEventListener('toggle', () => {
    if (group.open) groups.forEach(other => { if (other !== group) other.open = false; });
  }));
  document.addEventListener('click', event => {
    if (!event.target.closest('.nav-group')) groups.forEach(group => { group.open = false; });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      groups.forEach(group => { if (group.open) { group.open = false; group.querySelector('summary').focus(); } });
      document.body.classList.remove('nav-mobile-active');
      const toggle = document.querySelector('.mobile-nav-toggle');
      toggle?.classList.remove('open');
      toggle?.setAttribute('aria-expanded', 'false');
    }
  });
  const toggle = document.querySelector('.mobile-nav-toggle');
  if (toggle) {
    const observer = new MutationObserver(() => toggle.setAttribute('aria-expanded', String(document.body.classList.contains('nav-mobile-active'))));
    observer.observe(document.body, { attributes:true, attributeFilter:['class'] });
  }
  if (!document.querySelector('.home-intro')) return;
  const order = ['programs','facilities','coaches','pathway','hall-of-fame','gallery','mlb-baseball','associated-network','future-arena','shop','tournaments','reviews','contact'];
  const anchor = document.querySelector('.home-intro');
  let previous = anchor;
  const longSections = new Map([['pathway','Coaching and development pathway'],['mlb-baseball','Baseball programs'],['associated-network','Associated club network'],['future-arena','Upcoming training areas'],['shop','Shop equipment and build a kit'],['tournaments','Tournaments, fixtures and live scores'],['reviews','Player and parent feedback']]);
  order.forEach(id => {
    const section = document.getElementById(id);
    if (!section) return;
    let item = section;
    if (longSections.has(id)) {
      const details = document.createElement('details');
      details.className = 'content-disclosure';
      const summary = document.createElement('summary');
      summary.textContent = longSections.get(id);
      details.append(summary, section);
      item = details;
    }
    previous.after(item);
    previous = item;
  });
  const revealDestination = () => {
    const target = document.getElementById(location.hash.slice(1));
    const parent = target?.closest('details');
    if (parent) parent.open = true;
  };
  document.querySelectorAll('a[href^="#"]').forEach(link => link.addEventListener('click', () => {
    const target = document.getElementById(link.hash.slice(1));
    const parent = target?.closest('details');
    if (parent) parent.open = true;
  }));
  window.addEventListener('hashchange', revealDestination);
  revealDestination();
});
