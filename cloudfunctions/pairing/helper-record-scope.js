// Removal history also covers households whose old records predate hard deletion.
function stamp(value){
  if(typeof value==='number')return value;
  return Date.parse(value||'')||0;
}
function boundaries(household){
  const cutoff=new Map(),joins=new Map((household.helpers||[]).map(member=>[member.id,stamp(member.joinedAt)]));
  for(const event of household.pairingHistory||[]){
    const id=event.helperId||event.applicantId;
    const at=stamp(event.createdAt||event.at);
    if(!id||!at)continue;
    if(event.type==='helper_left'||event.type==='helper_unbound'){
      cutoff.set(id,Math.max(cutoff.get(id)||0,at));
    }else if(event.type==='join_approved'&&event.role==='helper'){
      joins.set(id,Math.max(joins.get(id)||0,at));
    }
  }
  return {cutoff,joins};
}
function joinedAt(household,id){
  return boundaries(household).joins.get(id)||0;
}
function scope(household){
  const active=new Set(household.helperOpenIds||(household.helpers||[]).map(person=>person.id));
  const {cutoff,joins}=boundaries(household);
  return record=>{
    const id=record.helperId,created=stamp(record.assignedAt||record.createdAt);
    return active.has(id)&&(!record.helperJoinedAt||record.helperJoinedAt===joins.get(id))&&(!joins.get(id)||created>=joins.get(id))&&
      (!cutoff.has(id)||created>cutoff.get(id)||created===cutoff.get(id)&&joins.get(id)===created);
  };
}
function visibleTasks(household,tasks){
  const visible=scope(household),byId=new Map(tasks.map(task=>[task.id,task]));
  function valid(task,visited=new Set()){
    if(!task||!visible(task)||visited.has(task.id))return false;
    const sourceId=task.rootId||task.deferredFrom;
    if(!sourceId)return true;
    const source=byId.get(sourceId);
    if(!source||source.helperId!==task.helperId)return false;
    visited.add(task.id);
    return valid(source,visited);
  }
  return tasks.filter(task=>valid(task));
}
module.exports={scope,visibleTasks,joinedAt};
