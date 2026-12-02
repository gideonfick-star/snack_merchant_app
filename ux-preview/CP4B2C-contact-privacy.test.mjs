import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const extract=(name,next)=>app.slice(app.indexOf(`const ${name} =`),app.indexOf(`const ${next} =`,app.indexOf(`const ${name} =`)));
const fields={name:'Test',phone:'123',email:'test@example.invalid',orderType:'Delivery',address:'Test address',notes:'Test notes'};
function harness({cart=[{id:'a',qty:2}],shared='same',active=null}={}){
 const state={details:{...fields},payment:'Pay Online',clears:0,stale:false};
 const ctx={RECOVERY_ENABLED:true,cart,localStorage:{getItem:()=>''},recoveryStorageKey:'r',basketKey:'b',productOptions:[],makeCustomerCartLine:()=>{},recordRecovery:()=>({}),finishRecovery:()=>{},refreshRecoveryState:()=>{},setRecoveryRetry:()=>{},setRecoveryMessage:()=>{},paymentGuidance:()=>'',basketIdentity:x=>x===cart?'same':shared,recoverCart:()=>({lines:[]}),clearSavedCustomerBasket:()=>state.clears++,setStaleCheckout:x=>state.stale=x,setBasketNotice:()=>{},setCustomer:x=>state.details=x,setPaymentMethod:x=>state.payment=x,setShowOrderConfirm:()=>{},setShowEftConfirm:()=>{},submissionLock:{current:false},staleCheckout:false,recoveryState:{active},basketTimestamp:{current:0},setCart:fn=>{state.cart=fn(cart)}};
 vm.createContext(ctx);
 vm.runInContext(extract('resetCheckoutForm','refreshRecoveryState')+extract('acceptRecoveredOrder','checkRecoveredOrder')+extract('changeCustomerQuantity','clearSavedCustomerBasket')+';globalThis.accept=acceptRecoveredOrder;globalThis.change=changeCustomerQuantity;',ctx);
 return {state,ctx};
}
test('confirmed recovery of matching basket clears every checkout field and resets payment',()=>{const {state,ctx}=harness();ctx.accept({basket:'same'},{order_number:'T'});assert.equal(state.clears,1);assert.equal(Object.values(state.details).every(v=>v===''),true);assert.equal(state.payment,'EFT / Proof of Payment');});
test('recovery does not reset an unrelated basket or its contact details',()=>{const {state,ctx}=harness({shared:'different'});ctx.accept({basket:'same'},{order_number:'T'});assert.equal(state.clears,0);assert.equal(state.stale,true);assert.equal(state.details.name,'Test');});
test('removing final line clears abandoned contact details; ordinary quantity edits preserve them',()=>{const {state,ctx}=harness();ctx.change('a',1);assert.equal(state.details.name,'Test');ctx.change('a',0);assert.equal(Object.values(state.details).every(v=>v===''),true);});
test('unresolved recovery blocks final-line removal and preserves contact details',()=>{const {state,ctx}=harness({active:{token:'pending'}});ctx.change('a',0);assert.equal(state.cart,undefined);assert.equal(state.details.name,'Test');});
