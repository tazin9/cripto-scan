import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRepositorioSupabase } from '../site/repositorio-supabase.js';
import { montarRegistro } from '../site/regras.js';

// Dados FICTÍCIOS de exemplo.
const CA = '00000000-0000-4000-8000-00000000000a';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const ADMIN = { admin: true };
const REPETIDO = { message: 'Nº da ordem já lançado' };
const SEM_CONEXAO = /Sem conexão com o servidor/;
const NADA_ALTERADO = /Nada foi alterado/;

const compra = { moeda: 'btc', cotada: 'brl', quantidade: '0,002', preco: '310.000,00', total: '620,00', dataHora: '03/12/2026 10:00' };
function novo(numOrdem, extra = {}) {
  const ctx = { carteiraId: CA, temComprovante: false, agora: '2026-12-04T12:00:00', gerarId: () => 'x1' };
  return { ...montarRegistro('compra', { ...compra, numOrdem }, ctx).registro, ...extra };
}

const COLUNAS_ENVIO = ['carteira_id', 'num_ordem', 'data_hora', 'conta', 'tipo', 'par', 'lado', 'preco', 'quantidade', 'total', 'taxa', 'moeda_taxa', 'comprovante', 'obs', 'estado', 'motivo'];
const COLUNAS_CORRECAO = COLUNAS_ENVIO.filter((c) => c !== 'carteira_id');

// Cliente falso: tabelas em memória, com as concessões de coluna e o índice único do banco.
// 'falhas[chave]' (ex.: 'transacoes.insert') força um erro; 'rede[chave]' faz a chamada lançar.
function clienteFalso({ email = 'a@exemplo.com', provedores = ['google'], tabelas = {}, maximo = 1000 } = {}) {
  const banco = { administradores: [], carteiras: [], membros: [], transacoes: [], ...tabelas };
  const c = {
    banco, chamadas: [], arquivos: new Map(), falhas: {}, rede: {}, semLinhas: false, email, invocacoes: [], trocas: [],
    funcao: { data: { carteira: {} }, error: null },
  };
  let n = 0;
  const falhou = (chave) => {
    if (c.rede[chave]) throw new TypeError('Failed to fetch');
    return c.falhas[chave] ?? null;
  };
  function consulta(tabela) {
    const q = { op: 'select', filtros: [], ordem: [], faixa: null, um: null, valores: null, contar: false };
    const b = {
      select(_colunas, opcoes) { if (opcoes?.count) q.contar = true; return b; },
      insert(valores) { q.op = 'insert'; q.valores = valores; return b; },
      update(valores) { q.op = 'update'; q.valores = valores; return b; },
      eq(coluna, valor) { q.filtros.push([coluna, valor]); return b; },
      order(coluna) { q.ordem.push(coluna); return b; },
      range(de, ate) { q.faixa = [de, ate]; return b; },
      single() { q.um = 'single'; return b; },
      maybeSingle() { q.um = 'maybe'; return b; },
      then(ok, nao) { return Promise.resolve().then(executar).then(ok, nao); },
    };
    function repetido(linha) {
      return tabela === 'transacoes' && linha.estado !== 'recusada' && banco.transacoes.some((t) =>
        t.id !== linha.id && t.carteira_id === linha.carteira_id && t.estado !== 'recusada' && t.num_ordem === linha.num_ordem);
    }
    function executar() {
      c.chamadas.push({ tabela, op: q.op, valores: q.valores, filtros: q.filtros });
      const erro = falhou(`${tabela}.${q.op}`);
      if (erro) return { data: null, error: erro, count: null };
      if (tabela === 'transacoes' && q.op !== 'select') {
        const permitidas = q.op === 'insert' ? COLUNAS_ENVIO : COLUNAS_CORRECAO;
        const proibida = Object.keys(q.valores).find((k) => !permitidas.includes(k));
        if (proibida) return { data: null, error: { code: '42501', message: `permission denied: ${proibida}` } };
      }
      const casam = () => banco[tabela].filter((l) => q.filtros.every(([k, v]) => l[k] === v));
      let linhas;
      if (q.op === 'select') {
        linhas = casam();
      } else if (q.op === 'insert') {
        const linha = { ...(tabela === 'membros' ? {} : { id: `id-${++n}` }), ...q.valores };
        if (tabela === 'carteiras') linha.meta_btc ??= null;
        if (tabela === 'transacoes') Object.assign(linha, { enviado_por: c.email, criada_em: `2026-12-04T12:00:${n}` });
        if (repetido(linha)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        banco[tabela].push(linha);
        linhas = [linha];
      } else {
        linhas = c.semLinhas ? [] : casam();
        if (linhas.some((l) => repetido({ ...l, ...q.valores }))) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        for (const l of linhas) Object.assign(l, q.valores);
      }
      const count = q.contar ? linhas.length : null;
      if (q.faixa) linhas = linhas.slice(q.faixa[0], q.faixa[1] + 1);
      const data = structuredClone(linhas.slice(0, maximo));
      if (!q.um) return { data, error: null, count };
      if (!data.length && q.um === 'single') return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
      return { data: data[0] ?? null, error: null, count };
    }
    return b;
  }
  c.from = consulta;
  c.auth = {
    async getSession() {
      const erro = falhou('auth.getSession');
      return { data: { session: c.email ? { user: { email: c.email, app_metadata: { providers: provedores } } } : null }, error: erro };
    },
    async updateUser(dados) {
      const erro = falhou('auth.updateUser');
      if (!erro) c.trocas.push(dados);
      return { data: {}, error: erro };
    },
  };
  c.functions = {
    async invoke(nome, { body }) {
      falhou('functions.invoke');
      c.invocacoes.push([nome, body]);
      return c.funcao;
    },
  };
  c.storage = {
    from(balde) {
      return {
        async upload(caminho, corpo, opcoes) {
          c.chamadas.push({ tabela: 'storage', op: 'upload', balde, caminho, corpo, opcoes });
          const erro = falhou('storage.upload');
          if (erro) return { data: null, error: erro };
          c.arquivos.set(caminho, corpo);
          return { data: { path: caminho }, error: null };
        },
        async createSignedUrl(caminho, segundos) {
          c.chamadas.push({ tabela: 'storage', op: 'url', balde, caminho, segundos });
          const erro = falhou('storage.url');
          if (erro) return { data: null, error: erro };
          return { data: { signedUrl: `https://exemplo.invalid/${caminho}?token=t` }, error: null };
        },
      };
    },
  };
  c.escritas = () => c.chamadas.filter((x) => ['insert', 'update', 'upload'].includes(x.op));
  return c;
}

function montar(opcoes) {
  const cliente = clienteFalso(opcoes);
  return { cliente, repo: criarRepositorioSupabase({ cliente }) };
}

test('ida e volta: campos viram colunas e voltam iguais, sem fuso e sem perder casas', async () => {
  const { cliente, repo } = montar();
  const entrada = novo('A-1', {
    quantidade: 0.00000033, preco: 300000, total: 0.099, taxa: 0.00000001, moedaTaxa: 'BTC', obs: 'ok', dataHora: '2026-03-01T00:30:05',
  });
  const salvo = await repo.enviar(entrada);
  const linha = cliente.banco.transacoes[0];
  assert.deepEqual(
    [linha.carteira_id, linha.num_ordem, linha.data_hora, linha.moeda_taxa, linha.quantidade, linha.taxa],
    [CA, 'A-1', '2026-03-01T00:30:05', 'BTC', 0.00000033, 0.00000001],
  );
  assert.deepEqual(salvo, { ...entrada, id: salvo.id });
  assert.deepEqual(await repo.listar(CA), [salvo]);
  assert.equal(entrada.id, '');
});

test('colunas numeric em texto voltam como número; nulos continuam nulos', async () => {
  const linha = {
    id: 'u1', carteira_id: CA, num_ordem: 'PROV-1', data_hora: null, conta: '', tipo: null, par: '', lado: '',
    preco: null, quantidade: '0.00000033', total: null, taxa: '0', moeda_taxa: '', comprovante: '', obs: '',
    estado: 'aguardando_leitura', motivo: '', enviado_por: 'a@exemplo.com', criada_em: '2026-12-04T12:00:00+00:00',
  };
  const [r] = await montar({ tabelas: { transacoes: [linha] } }).repo.listar(CA);
  assert.deepEqual(r, {
    id: 'u1', carteiraId: CA, numOrdem: 'PROV-1', dataHora: null, conta: '', tipo: null, par: '', lado: '',
    preco: null, quantidade: 0.00000033, total: null, taxa: 0, moedaTaxa: '', comprovante: '', obs: '',
    estado: 'aguardando_leitura', motivo: '',
  });
});

test('listar filtra pela carteira e não se contenta com a primeira página', async () => {
  const transacoes = Array.from({ length: 7 }, (_, i) => ({ id: `u${i}`, carteira_id: CA, num_ordem: `N${i}`, taxa: 0 }));
  transacoes.push({ id: 'outra', carteira_id: 'b', num_ordem: 'X', taxa: 0 });
  const { repo } = montar({ maximo: 3, tabelas: { transacoes } });
  assert.deepEqual((await repo.listar(CA)).map((r) => r.id), ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6']);
});

test('carteiras mapeia meta_btc', async () => {
  const { repo } = montar({ tabelas: { carteiras: [{ id: CA, nome: 'Fictícia', meta_btc: '0.5' }, { id: 'b', nome: 'B', meta_btc: null }] } });
  assert.deepEqual(await repo.carteiras(), [{ id: CA, nome: 'Fictícia', metaBtc: 0.5 }, { id: 'b', nome: 'B', metaBtc: null }]);
});

test('eu: administrador é quem o banco mostra em administradores', async () => {
  assert.deepEqual(await montar({ email: 'A@Exemplo.com' }).repo.eu(), { email: 'a@exemplo.com', admin: false, senha: false });
  const { repo } = montar({ email: 'chefe@exemplo.com', provedores: ['google', 'email'], tabelas: { administradores: [{ email: 'chefe@exemplo.com' }] } });
  assert.deepEqual(await repo.eu(), { email: 'chefe@exemplo.com', admin: true, senha: true });
});

test('eu sem sessão pede para entrar de novo', async () => {
  await assert.rejects(montar({ email: null }).repo.eu(), /sessão expirou/);
});

test('envio não manda id, autor nem data de criação, e apara o número', async () => {
  const { cliente, repo } = montar();
  await repo.enviar({ ...novo(' A-1 '), id: 'forjado', enviado_por: 'x', criada_em: 'y' });
  const { valores } = cliente.escritas()[0];
  assert.deepEqual(Object.keys(valores).sort(), [...COLUNAS_ENVIO].sort());
  assert.equal(valores.num_ordem, 'A-1');
});

test('número vazio não chega ao banco', async () => {
  const { cliente, repo } = montar();
  await assert.rejects(repo.enviar(novo('A-1', { numOrdem: '  ' })), { message: 'Informe o nº da ordem.' });
  assert.equal(cliente.escritas().length, 0);
});

test('comprovante: sobe o JPEG para a pasta da carteira e guarda só o caminho', async () => {
  const { cliente, repo } = montar();
  const salvo = await repo.enviar(novo('A-1', { comprovante: JPEG }));
  const [subida, insercao] = cliente.escritas();
  assert.deepEqual([subida.op, subida.balde, insercao.op], ['upload', 'comprovantes', 'insert']);
  assert.match(subida.caminho, new RegExp(`^${CA}/[0-9a-f-]{36}\\.jpg$`));
  assert.equal(subida.opcoes.contentType, 'image/jpeg');
  assert.equal(subida.corpo.type, 'image/jpeg');
  assert.deepEqual([...new Uint8Array(await subida.corpo.arrayBuffer())].slice(0, 4), [0xff, 0xd8, 0xff, 0xe0]);
  assert.equal(salvo.comprovante, subida.caminho);
});

test('falha no upload não grava o registro', async () => {
  const { cliente, repo } = montar();
  cliente.falhas['storage.upload'] = { message: 'new row violates row-level security policy', statusCode: '403' };
  await assert.rejects(repo.enviar(novo('A-1', { comprovante: JPEG })), /comprovante/i);
  cliente.falhas = {};
  cliente.rede['storage.upload'] = true;
  await assert.rejects(repo.enviar(novo('A-1', { comprovante: JPEG })), SEM_CONEXAO);
  assert.equal(cliente.banco.transacoes.length, 0);
});

test('imagem que não é o data URL de JPEG é recusada sem subir nada', async () => {
  const { cliente, repo } = montar();
  for (const comprovante of ['data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,"><x', 'data:text/html,oi']) {
    await assert.rejects(repo.enviar(novo('A-1', { comprovante })), /Comprovante inválido/);
  }
  assert.equal(cliente.escritas().length, 0);
});

test('número repetido (23505) vira a mensagem de sempre', async () => {
  const { repo } = montar();
  await repo.enviar(novo('A-1'));
  await assert.rejects(repo.enviar(novo('A-1')), REPETIDO);
  const outro = await repo.enviar(novo('A-2'));
  await assert.rejects(repo.corrigir(outro.id, { numOrdem: 'A-1' }, ADMIN), REPETIDO);
});

test('envio em dobro ao mesmo tempo: o banco aceita um só', async () => {
  const { cliente, repo } = montar();
  const r = await Promise.allSettled([repo.enviar(novo('A-1')), repo.enviar(novo('A-1'))]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(r.find((x) => x.status === 'rejected').reason.message, REPETIDO.message);
  assert.equal(cliente.banco.transacoes.length, 1);
});

test('correção manda só o que mudou e nunca as colunas proibidas', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  const novoValor = await repo.corrigir(r.id, { obs: 'x', id: 'outro', carteiraId: 'outra', estado: 'aprovada', motivo: 'm', enviado_por: 'z', criada_em: 'w' }, { admin: false });
  const { valores, filtros } = cliente.escritas().at(-1);
  assert.deepEqual(valores, { obs: 'x' });
  assert.deepEqual(filtros, [['id', r.id]]);
  assert.deepEqual(novoValor, { ...r, obs: 'x' });
});

test('correção que completa a leitura passa para em revisão', async () => {
  const { cliente, repo } = montar();
  const ctx = { carteiraId: CA, temComprovante: true, agora: '2026-12-04T12:00:00', gerarId: () => 'p1' };
  const r = await repo.enviar({ ...montarRegistro('compra', {}, ctx).registro, comprovante: JPEG });
  assert.equal(r.estado, 'aguardando_leitura');
  const { numOrdem, id, carteiraId, estado, motivo, comprovante, ...campos } = novo('A-1');
  const corrigido = await repo.corrigir(r.id, campos, { admin: false });
  assert.equal(corrigido.estado, 'em_revisao');
  assert.equal(corrigido.comprovante, r.comprovante);
  assert.equal('comprovante' in cliente.escritas().at(-1).valores, false);
});

test('correção com imagem nova sobe na carteira do registro guardado', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  const corrigido = await repo.corrigir(r.id, { comprovante: JPEG, carteiraId: 'outra' }, ADMIN);
  assert.ok(corrigido.comprovante.startsWith(`${CA}/`));
  assert.equal(cliente.arquivos.size, 1);
  cliente.falhas['storage.upload'] = { message: 'x' };
  await assert.rejects(repo.corrigir(r.id, { comprovante: JPEG, obs: 'y' }, ADMIN), /comprovante/i);
  assert.equal(cliente.banco.transacoes[0].obs, '');
});

test('aprovar e recusar', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  assert.equal((await repo.aprovar(r.id, ADMIN)).estado, 'aprovada');
  assert.deepEqual(cliente.escritas().at(-1).valores, { estado: 'aprovada', motivo: '' });
  const recusado = await repo.recusar(r.id, ' ilegível ', ADMIN);
  assert.deepEqual([recusado.estado, recusado.motivo], ['recusada', 'ilegível']);
  assert.deepEqual(cliente.escritas().at(-1).valores, { estado: 'recusada', motivo: 'ilegível' });
  const comCorrecao = await repo.aprovar(r.id, { ...ADMIN, correcoes: { numOrdem: 'A-9' } });
  assert.deepEqual([comCorrecao.numOrdem, comCorrecao.estado], ['A-9', 'aprovada']);
});

test('regras locais: não administrador é barrado antes de qualquer escrita', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  const antes = cliente.escritas().length;
  await assert.rejects(repo.aprovar(r.id, { admin: false, correcoes: { comprovante: JPEG } }), /Só o administrador pode aprovar|administrador/);
  await assert.rejects(repo.recusar(r.id, 'x', { admin: false }), /Só o administrador pode recusar/);
  await assert.rejects(repo.recusar(r.id, ' ', ADMIN), /motivo/);
  cliente.banco.transacoes[0].estado = 'aprovada';
  await assert.rejects(repo.corrigir(r.id, { obs: 'x', comprovante: JPEG }, { admin: false }), /já avaliado/);
  assert.equal(cliente.escritas().length, antes);
});

test('o banco é a autoridade: admin forjado recebe o erro do banco', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  cliente.falhas['transacoes.update'] = { code: '42501', message: 'new row violates row-level security policy' };
  await assert.rejects(repo.aprovar(r.id, ADMIN), /Sem permissão/);
  await assert.rejects(repo.recusar(r.id, 'x', ADMIN), /Sem permissão/);
});

test('atualização que não atinge linha nenhuma é erro, nunca sucesso', async () => {
  const { cliente, repo } = montar();
  const r = await repo.enviar(novo('A-1'));
  cliente.semLinhas = true;
  await assert.rejects(repo.corrigir(r.id, { obs: 'x' }, ADMIN), NADA_ALTERADO);
  await assert.rejects(repo.aprovar(r.id, ADMIN), NADA_ALTERADO);
  await assert.rejects(repo.recusar(r.id, 'x', ADMIN), NADA_ALTERADO);
});

test('id desconhecido ou invisível', async () => {
  await assert.rejects(montar().repo.aprovar('nada', ADMIN), { message: 'Registro não encontrado.' });
});

test('erros de rede e do banco viram mensagem em português', async () => {
  const { cliente, repo } = montar();
  cliente.rede['transacoes.select'] = true;
  await assert.rejects(repo.listar(CA), SEM_CONEXAO);
  cliente.rede = {};
  // O postgrest-js devolve a falha de rede como erro sem código, em vez de lançar.
  cliente.falhas['carteiras.select'] = { code: '', message: 'TypeError: Failed to fetch' };
  await assert.rejects(repo.carteiras(), SEM_CONEXAO);
  cliente.falhas = { 'transacoes.insert': { code: '23514', message: 'violates check constraint' } };
  await assert.rejects(repo.enviar(novo('A-1')), /banco recusou os dados/);
  cliente.falhas = { 'transacoes.select': { code: 'XX000', message: 'boom' } };
  await assert.rejects(repo.listar(CA), /Não consegui ler as transações.*XX000/);
  cliente.falhas = { 'transacoes.select': { code: 'PGRST303', message: 'JWT expired' } };
  await assert.rejects(repo.listar(CA), /sessão expirou/);
});

test('permissão negada sem sessão é sessão expirada', async () => {
  const { cliente, repo } = montar({ email: null });
  cliente.falhas['transacoes.insert'] = { code: '42501', message: 'permission denied for table transacoes' };
  await assert.rejects(repo.enviar(novo('A-1')), /sessão expirou/);
});

const resposta = (status, corpo) => ({ name: 'FunctionsHttpError', context: new Response(JSON.stringify(corpo), { status }) });

test('cadastrar chama a função usuarios, uma vez, e devolve a carteira', async () => {
  const { cliente, repo } = montar();
  cliente.funcao = { data: { carteira: { id: CA, nome: 'Fictícia', metaBtc: null } }, error: null };
  const carteira = await repo.cadastrar({ nome: ' Fictícia ', usuario: ' maria ', senha: 'ficticia-123' });
  assert.deepEqual(carteira, { id: CA, nome: 'Fictícia', metaBtc: null });
  assert.deepEqual(cliente.invocacoes, [['usuarios', { acao: 'criar', nome: 'Fictícia', usuario: 'maria', senha: 'ficticia-123' }]]);
  assert.equal(cliente.escritas().length, 0);
  await repo.cadastrar({ nome: 'F', usuario: 'g@exemplo.com', senha: '' });
  assert.equal('senha' in cliente.invocacoes[1][1], false);
});

test('redefinirSenha chama a função', async () => {
  const { cliente, repo } = montar();
  cliente.funcao = { data: { ok: true }, error: null };
  await repo.redefinirSenha({ usuario: ' maria ', senha: 'ficticia-456' });
  assert.deepEqual(cliente.invocacoes, [['usuarios', { acao: 'redefinirSenha', usuario: 'maria', senha: 'ficticia-456' }]]);
});

test('erros da função chegam em português e sem o domínio interno', async () => {
  const { cliente, repo } = montar();
  const tentar = () => repo.cadastrar({ nome: 'F', usuario: 'maria', senha: 'ficticia-123' });
  const casos = [
    [resposta(409, { erro: 'Usuário já existe' }), /^Usuário já existe$/],
    [resposta(500, { erro: 'sobrou maria@cripto-scan.invalid' }), /^sobrou maria$/],
    [resposta(401, { code: 401, message: 'Invalid JWT' }), /sessão expirou/],
    [resposta(404, { code: 'NOT_FOUND', message: 'x' }), /não está publicada/],
    [resposta(546, 'texto'), /erro 546/],
    [{ name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') }, /Não confirmei o resultado/],
    [{ name: 'FunctionsRelayError', context: new Response('x', { status: 502 }) }, /Não confirmei o resultado/],
  ];
  for (const [error, esperado] of casos) {
    cliente.funcao = { data: null, error };
    await assert.rejects(tentar(), (e) => esperado.test(e.message));
  }
  cliente.rede['functions.invoke'] = true;
  await assert.rejects(tentar(), /Não confirmei o resultado/);
});

test('trocarSenha usa a própria sessão', async () => {
  const { cliente, repo } = montar();
  await repo.trocarSenha('ficticia-789');
  assert.deepEqual(cliente.trocas, [{ password: 'ficticia-789' }]);
  cliente.falhas['auth.updateUser'] = { code: 'same_password' };
  await assert.rejects(repo.trocarSenha('ficticia-789'), /diferente/);
  cliente.falhas = {};
  cliente.rede['auth.updateUser'] = true;
  await assert.rejects(repo.trocarSenha('ficticia-789'), SEM_CONEXAO);
});

test('urlComprovante pede um link assinado curto', async () => {
  const { cliente, repo } = montar();
  assert.equal(await repo.urlComprovante(`${CA}/f.jpg`), `https://exemplo.invalid/${CA}/f.jpg?token=t`);
  const { balde, segundos } = cliente.chamadas.at(-1);
  assert.equal(balde, 'comprovantes');
  assert.ok(segundos > 0 && segundos <= 120);
  cliente.falhas['storage.url'] = { message: 'Object not found' };
  await assert.rejects(repo.urlComprovante(`${CA}/f.jpg`), /Não consegui abrir o comprovante/);
});
