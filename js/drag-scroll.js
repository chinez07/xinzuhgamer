// Arraste com mouse em faixas de navegação. O toque usa a rolagem nativa.
(function(root){
  'use strict';
  function enableDragScroll(track){
    var drag=null,suppressClick=false;
    track.addEventListener('pointerdown',function(event){
      suppressClick=false;
      if(event.pointerType!=='mouse'||event.button!==0||!event.target.closest('a, button')||track.scrollWidth<=track.clientWidth)return;
      drag={id:event.pointerId,x:event.clientX,left:track.scrollLeft,moved:false};
    });
    track.addEventListener('pointermove',function(event){
      if(!drag||event.pointerId!==drag.id||!event.buttons)return;
      var delta=event.clientX-drag.x;
      if(!drag.moved&&Math.abs(delta)<6)return;
      if(!drag.moved){
        drag.moved=true;
        suppressClick=true;
        track.setPointerCapture(event.pointerId);
        track.classList.add('is-dragging');
      }
      track.scrollLeft=drag.left-delta;
    });
    function end(event){
      if(drag?.id!==event.pointerId)return;
      drag=null;
      track.classList.remove('is-dragging');
    }
    root.addEventListener('pointerup',end);
    track.addEventListener('pointercancel',end);
    track.addEventListener('lostpointercapture',end);
    track.addEventListener('dragstart',function(event){event.preventDefault();});
    track.addEventListener('click',function(event){
      if(!suppressClick||event.detail===0)return;
      event.preventDefault();
      event.stopPropagation();
    },true);
  }
  root.document.querySelectorAll('[data-drag-scroll]').forEach(enableDragScroll);
})(window);
