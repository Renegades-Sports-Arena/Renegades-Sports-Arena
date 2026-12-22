(() => {
  let saved;
  try { saved = localStorage.getItem('renegades-theme'); } catch (_) {}
  document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light';
  document.addEventListener('DOMContentLoaded', () => {
    const sky=document.createElement('canvas');
    sky.id='academySky';
    sky.setAttribute('aria-hidden','true');
    document.body.prepend(sky);
    function paint(){
      if(document.documentElement.dataset.theme!=='dark')return;
      const w=sky.width=Math.min(2000,Math.ceil(innerWidth*1.25));
      const h=sky.height=Math.min(1400,Math.ceil(innerHeight*1.2));
      const ctx=sky.getContext('2d');
      let seed=631;
      const random=()=>((seed=seed*16807%2147483647)/2147483647);
      for(let i=0;i<w*h/1800;i++){
        const x=random()*w,y=random()*h,size=random()**6*1.2+.28;
        ctx.fillStyle='rgba(214,239,255,'+(.18+random()*.69)+')';
        ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.fill();
      }
      ctx.globalCompositeOperation='screen';
      for(const [phase,color,opacity] of [[1.4,'108,105,242',.23],[.6,'49,168,252',.34],[0,'51,245,205',.48]]){
        for(let x=-100;x<w+100;x+=2){
          const u=x/w, wave=5.8*u+phase;
          const fold=Math.sin(wave*2.1+.6*Math.sin(wave*3));
          const edge=h*(.35+.14*Math.cos(wave)+.052*fold+.014*Math.sin(wave*6+fold)+phase*.085);
          const length=h*(.26+.18*Math.sin(wave+1)**2+.04*random());
          const alpha=opacity*(.35+.65*Math.sin(wave*1.2+.7)**2)*(.75+.25*random());
          const g=ctx.createLinearGradient(0,edge-length,0,edge+h*.09);
          for(const [offset,strength] of [[0,0],[.48,.21],[.75,.66],[.83,1],[.9,.26],[1,0]])
            g.addColorStop(offset,'rgba('+color+','+alpha*strength+')');
          ctx.fillStyle=g;
          const slope=length*(.15+.06*Math.sin(wave));
          ctx.beginPath();ctx.moveTo(x-slope,edge-length);ctx.lineTo(x-slope+2.4,edge-length);
          ctx.lineTo(x+2.4,edge+h*.09);ctx.lineTo(x,edge+h*.09);ctx.fill();
        }
      }
    }
    let resize;
    window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(paint,180)});
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-toggle';
    const update = () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      if(dark)paint();
      button.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
      const icon=dark ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>' : '<path d="M20.8 13A9 9 0 1 1 11 3.2 7 7 0 0 0 20.8 13Z"/>';
      button.innerHTML = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">${icon}</svg>`;
      button.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    };
    button.addEventListener('click', () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem('renegades-theme', theme); } catch (_) {}
      update();
    });
    update();
    document.body.append(button);
  });
})();
