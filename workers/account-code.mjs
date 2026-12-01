const accountCodeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const accountCodePattern = /^ZS-[0-9A-HJKMNP-TV-Z]{8}$/;

export async function getOrCreateAccountCode(db, uid) {
  const path = 'accountCodes/' + uid;
  for (let attempt = 0; attempt < 6; attempt++) {
    const account = await db.get(path);
    if (account.data?.code) return {code:account.data.code};

    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const code = 'ZS-' + Array.from(bytes, byte => accountCodeAlphabet[byte & 31]).join('');
    const claim = await db.get('accountCodeClaims/' + code);
    if (claim.data) continue;

    try {
      await db.commit([{doc:account,patch:{code}},{doc:claim,patch:{uid}}]);
      return {code};
    } catch (error) {
      if (!error.conflict) throw error;
    }
  }
  throw Object.assign(Error('Não foi possível gerar o código da conta agora.'), {status:503});
}
