export function staffCasePath(role,id) {
  return 'staffCaseAssignments/'+role+'-'+id;
}

export function staffCaseAssignment(caseRow,doc) {
  return doc?.data&&doc.data.revision===caseRow.revision?doc.data:null;
}

export function staffDecisionEvent(actor,area,caseId,decision,createdAtMs=Date.now()) {
  return {
    doc:{path:'staffDecisionHistory/'+crypto.randomUUID(),version:null},
    patch:{actorUid:actor.uid,actorName:String(actor.name||'').slice(0,100),area,caseId,decision,createdAtMs}
  };
}

export async function distributeStaffCases(db,role,cases,ownerUid) {
  const ordered=[...cases].sort((a,b)=>a.createdAtMs-b.createdAtMs||a.id.localeCompare(b.id));
  const candidates=(await db.staffCaseReviewers(role)).filter(uid=>uid!==ownerUid).sort();
  const paths=ordered.map(row=>staffCasePath(role,row.id));
  const eligible=(uid,row)=>candidates.includes(uid)&&!row.excluded.includes(uid)&&!(row.ownerOnly);
  let assignments;
  for(let attempt=0;attempt<3;attempt++){
    assignments=new Map((await db.getMany(paths)).map(doc=>[doc.path,doc]));
    const counts=new Map(candidates.map(uid=>[uid,0]));
    for(const row of ordered){
      const saved=staffCaseAssignment(row,assignments.get(staffCasePath(role,row.id)));
      if(!saved?.forwardedAtMs&&eligible(saved?.uid,row))counts.set(saved.uid,counts.get(saved.uid)+1);
    }
    const changes=[];
    for(const row of ordered){
      const doc=assignments.get(staffCasePath(role,row.id));
      const saved=staffCaseAssignment(row,doc);
      if(saved?.forwardedAtMs||eligible(saved?.uid,row))continue;
      const uid=candidates.reduce((best,next)=>eligible(next,row)&&(!best||counts.get(next)<counts.get(best))?next:best,'')||ownerUid;
      if(uid===saved?.uid)continue;
      if(counts.has(uid))counts.set(uid,counts.get(uid)+1);
      const patch={uid,revision:row.revision,assignedAtMs:Date.now(),forwardedAtMs:0,note:''};
      changes.push({doc,patch});
    }
    if(!changes.length)break;
    try{
      await db.commit(changes);
      for(const {doc,patch} of changes)assignments.set(doc.path,{...doc,data:patch});
      break;
    }catch(error){
      if(!error.conflict||attempt===2)throw error;
    }
  }
  return ordered.map(row=>({...row,assignment:staffCaseAssignment(row,assignments.get(staffCasePath(role,row.id)))}));
}
