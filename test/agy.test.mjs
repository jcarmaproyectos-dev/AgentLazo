import {test,expect} from 'vitest'
import {readAgy} from '../core/agy-result.cjs'
const delta=(text_delta,state='DONE',step_type='agent_response')=>JSON.stringify({event:'step_update',step_update:{step_type,step_index:3,state,text_delta}})
const end=(response='',status='SUCCESS')=>JSON.stringify({event:'result',result:{status,response}})
test('mensaje numérico repartido y resultado vacío',()=>{
 expect(readAgy([delta('secreto','DONE','run_command'),delta('4','RUNNING'),delta('2'),end()].join('\n')).response).toBe('42')
 expect(readAgy(end(0)).response).toBe('0')
})
test('texto final tiene prioridad y los fallos no se convierten en éxito',()=>{
 expect(readAgy(delta('texto')+'\n'+end('final')).response).toBe('final')
 expect(readAgy(delta('texto')+'\n'+end('','ERROR')).status).toBe('ERROR')
 for(const data of [delta('1'),end(),delta('parcial','RUNNING')+'\n'+end(),delta('secreto','DONE','thinking')+'\n'+end()])expect(()=>readAgy(data)).toThrow()
})
