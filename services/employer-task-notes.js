function displayEmployerNotes(task,household,lang,viewerId){
 return [...(task.employerNotes||[])].sort((a,b)=>a.createdAt-b.createdAt).map(note=>{
  const name=(household?.employers||[]).find(member=>member.id===note.authorId)?.name||note.authorName||(lang==='zh'?'雇主':'Employer');
  return {...note,name,initial:Array.from(name.trim())[0]?.toUpperCase()||'?',displayText:(lang==='id'?note.textId:lang==='zh'?note.textZh:note.textEn)||note.text,editable:note.authorId===viewerId};
 });
}
module.exports={displayEmployerNotes};
