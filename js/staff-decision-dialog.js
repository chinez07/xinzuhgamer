(function () {
  'use strict';
  const dialog=document.getElementById('staffDecisionDialog');
  const form=dialog.querySelector('form');
  const title=document.getElementById('staffDecisionTitle');
  const summary=document.getElementById('staffDecisionSummary');
  const field=document.getElementById('staffDecisionField');
  const label=document.getElementById('staffDecisionLabel');
  const note=document.getElementById('staffDecisionNote');
  const confirm=document.getElementById('staffDecisionConfirm');
  const cancel=document.getElementById('staffDecisionCancel');
  const error=document.getElementById('staffDecisionError');
  let finish;

  form.addEventListener('submit',event=>{
    event.preventDefault();
    const value=note.value.trim();
    if(note.required&&(value.length<note.minLength||value.length>note.maxLength)){
      error.textContent='Confira o preenchimento antes de confirmar.';
      note.focus();
      return;
    }
    dialog.close('confirm');
  });
  cancel.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    finish?.(dialog.returnValue==='confirm'?note.value.trim():null);
    finish=null;
    form.reset();
  });

  window.ZuhStaffDecision={
    open({heading,description,action,reject=false,input='',min=10,max=500}){
      if(dialog.open||finish) return Promise.resolve(null);
      dialog.returnValue='';
      title.textContent=heading;
      summary.textContent=description;
      confirm.textContent=action;
      confirm.classList.toggle('staff-decision-danger',reject);
      label.textContent=input||(reject?'Motivo da recusa':'');
      note.required=Boolean(input||reject);
      note.minLength=min;
      note.maxLength=max;
      field.hidden=!note.required;
      error.textContent='';
      const response=new Promise(resolve=>{finish=resolve;});
      dialog.showModal();
      (note.required?note:cancel).focus();
      return response;
    }
  };
})();
