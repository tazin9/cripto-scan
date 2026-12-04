// Os serviços do núcleo sobre o supabase-js. 'createClient' entra por fora para os testes rodarem no Node.
const SEM_SESSAO = { persistSession: false, autoRefreshToken: false };

// As funções recebem as chaves novas num dicionário JSON; projetos antigos, nas variáveis antigas.
export function lerChave(dicionario, antiga) {
  let nova;
  try {
    nova = JSON.parse(dicionario).default;
  } catch {
    nova = undefined;
  }
  const chave = nova || antiga;
  if (!chave) throw new Error('A função está sem chave do projeto.');
  return chave;
}

// Só o código segue adiante: o texto original pode trazer dados do pedido.
function falha(erro) {
  const codigos = { email_exists: 'ja_existe', user_already_exists: 'ja_existe', weak_password: 'senha_fraca', email_address_invalid: 'endereco_invalido' };
  const codigo = codigos[erro?.code] ?? (/already been registered/i.test(erro?.message) ? 'ja_existe' : undefined);
  return Object.assign(new Error('falha no serviço'), { codigo });
}

function dados({ data, error }) {
  if (error) throw falha(error);
  return data;
}

export function criarServicos({ createClient, url, chavePublica, chaveSecreta }) {
  return {
    // Com o cabeçalho de quem chamou: vale a regra de acesso do banco.
    async lerAdministradores(autorizacao) {
      const chamador = createClient(url, chavePublica, { auth: SEM_SESSAO, global: { headers: { Authorization: autorizacao } } });
      return chamador.from('administradores').select('email').limit(1);
    },

    // Com a chave de serviço: só depois de confirmado o administrador.
    comPoderes() {
      const banco = createClient(url, chaveSecreta, { auth: SEM_SESSAO });
      const existe = async (tabela, email) => dados(await banco.from(tabela).select('email').eq('email', email).limit(1)).length > 0;
      return {
        ehAdministrador: (email) => existe('administradores', email),
        ehMembro: (email) => existe('membros', email),

        async criarConta(email, senha) {
          return dados(await banco.auth.admin.createUser({ email, password: senha, email_confirm: true })).user.id;
        },
        // A API de administração não busca por e-mail: percorre a lista.
        async buscarConta(email) {
          for (let page = 1; page <= 500; page += 1) {
            const { users } = dados(await banco.auth.admin.listUsers({ page, perPage: 200 }));
            if (!users.length) return null;
            const conta = users.find((u) => u.email?.toLowerCase() === email);
            if (conta) return conta.id;
          }
          throw falha();
        },
        async trocarSenha(id, senha) {
          dados(await banco.auth.admin.updateUserById(id, { password: senha }));
        },
        async apagarConta(id) {
          dados(await banco.auth.admin.deleteUser(id));
        },

        async criarCarteira(nome, metaBtc) {
          const c = dados(await banco.from('carteiras').insert({ nome, meta_btc: metaBtc }).select('id,nome,meta_btc').single());
          return { id: c.id, nome: c.nome, metaBtc: c.meta_btc === null ? null : Number(c.meta_btc) };
        },
        async incluirMembro(carteiraId, email) {
          dados(await banco.from('membros').insert({ carteira_id: carteiraId, email }));
        },
        async apagarCarteira(id) {
          if (!dados(await banco.from('carteiras').delete().eq('id', id).select('id'))?.length) throw falha();
        },
      };
    },
  };
}
