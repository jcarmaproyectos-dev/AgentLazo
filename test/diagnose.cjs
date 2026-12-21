// Consultas oficiales sin inferencia. No muestra correos, credenciales ni datos crudos.
const {probe} = require('../core/providers.cjs')
async function check(id) {
  const x = await probe(id)
  const metrics = x.rows?.map(({window, remaining, reset})=>({window,remaining,reset}))
  console.log(JSON.stringify({id,version:x.version,error:x.error,metrics,modelCount:x.models?.length}))
  if (x.error) process.exitCode = 1
}
Promise.all(['codex','agy'].map(check)).catch(()=>{process.exitCode=2})
