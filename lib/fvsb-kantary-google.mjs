// Credentials stay in memory. Never expose Google's response or the bearer token in logs.
export async function kantaryClient(env=process.env,request=fetch,identity) {
  return sheetsClient(JSON.parse(env.FVSB_KANTARY_SYNC),'FVSB Kantary Hotel_Record',request,identity);
}

export async function sheetsClient({provider,account,sheet},expectedTitle,request=fetch,identity) {
  if(!/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[\w-]+\/providers\/[\w-]+$/.test(provider)
    || !/^[\w-]+@[\w-]+\.iam\.gserviceaccount\.com$/.test(account) || !/^[\w-]+$/.test(sheet))throw Error('configuration');
  const signal=AbortSignal.timeout(18000);
  async function call(step,url,token,body){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const res=await request(url,{signal,redirect:'error',method:body?'POST':'GET',headers,body:JSON.stringify(body)});
    if(!res.ok)throw Error(step+' '+res.status);
    return res.json();
  }
  const jwt=identity || await (await import('@vercel/oidc')).getVercelOidcToken();
  const {access_token}=await call('exchange','https://sts.googleapis.com/v1/token',null,{
    audience:'//iam.googleapis.com/'+provider,subjectToken:jwt,
    grantType:'urn:ietf:params:oauth:grant-type:token-exchange',
    requestedTokenType:'urn:ietf:params:oauth:token-type:access_token',
    subjectTokenType:'urn:ietf:params:oauth:token-type:jwt',scope:'https://www.googleapis.com/auth/cloud-platform'
  });
  if(!access_token)throw Error('exchange');
  const {accessToken}=await call('iam','https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+account+':generateAccessToken',
    access_token,{scope:['https://www.googleapis.com/auth/spreadsheets'],lifetime:'300s'});
  if(!accessToken)throw Error('iam');
  const base='https://sheets.googleapis.com/v4/spreadsheets/'+sheet;
  return {
    async read(titles,range='A1:I101'){
      const query=new URLSearchParams({fields:'properties(title),sheets(properties(sheetId,title,gridProperties(rowCount)),data(rowData(values(effectiveValue,formattedValue,userEnteredValue,note))))'});
      for(const title of titles)query.append('ranges',title+'!'+range);
      const result=await call('read',base+'?'+query,accessToken);
      if(result.properties?.title!==expectedTitle)throw Error('unexpected file');
      return result.sheets;
    },
    write:requests=>call('write',base+':batchUpdate',accessToken,{requests})
  };
}
