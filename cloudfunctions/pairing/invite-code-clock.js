// Called only after validating the invite, household, role and caller identity.
// The enclosing transaction makes the first welcome-page open win atomically.
async function activate(ref,invite,houseRef,now=Date.now()) {
 if(invite.startsOnOpen&&!invite.expiresAt){
  invite.activatedAt=now;invite.expiresAt=now+60000;
  await ref.update({data:{activatedAt:now,expiresAt:invite.expiresAt}});
  await houseRef.update({data:{pairCodeActivatedAt:now,pairCodeExpiresAt:invite.expiresAt}});
 }
 return invite;
}
module.exports={activate};
