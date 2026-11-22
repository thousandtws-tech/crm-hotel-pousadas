const fs = require('fs');
for (const s of ['channex','detalhe','infobip','spedy','zapi']) {
  const f = `src/app/features/integracoes/integracao-${s}.store.ts`;
  let t = fs.readFileSync(f, 'utf8');
  const cls = (t.match(/export const (\w+) = signalStore/) || [])[1];
  const refsT = cls.replace(/Store$/, 'Refs');
  // 1) remove o bloco mal inserido no withProps: "let refs..." até "vincular(...){...},\n"
  t = t.replace(/\n\s*let refs:[^\n]*\n[\s\S]*?vincular\(r:[^)]*\): void \{[\s\S]*?\}\s*,?\n/, '\n');
  // 2) refs no state interface + init
  const stateIface = (t.match(/interface (\w+State)\s*\{/) || [])[1];
  t = t.replace(new RegExp(`(interface ${stateIface} \{)`), `$1\n  refs: ${refsT} | null;`);
  t = t.replace(/(withState<\w+State>\(\{)/, `$1\n    refs: null,`);
  // 3) vincular no return do withMethods (após "return {")
  t = t.replace(/(withMethods\([\s\S]*?return \{)/, `$1\n    /** Liga os inputs de rota e recarrega ao mudar. */\n    vincular(r: ${refsT}): void {\n      patchState(store, { refs: r });\n    },`);
  // 4) effect no onInit
  if (!/store\.refs\(\)/.test(t.split('withHooks')[1] || '')) {
    t = t.replace(/(onInit\(store[^)]*\)\s*\{)/, `$1\n      effect(() => {\n        const r = store.refs();\n        if (!r) return;\n        r.ambiente();${/provedor: Signal/.test(t) ? ' r.provedor();' : ''}\n        store.carregar();\n      });`);
  }
  // 5) refs.X() -> store.refs()!.X()
  t = t.replace(/\brefs\.(ambiente|provedor)\(\)/g, 'store.refs()!.$1()');
  fs.writeFileSync(f, t);
  console.log('OK', s);
}
