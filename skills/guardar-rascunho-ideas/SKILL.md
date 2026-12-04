---
name: "guardar-rascunho-ideas"
description: "Quando o dono pedir para guardar ideias não aplicadas (ideias deixadas de fora por agora, modelos de referência) no arquivo rascunho-ideias da pasta docs dentro de data-base."
---

# Guardar rascunho de ideias

Use quando o dono pedir, no chat, para guardar, anotar ou arquivar uma ideia que ele não quer aplicar agora, ou um modelo para servir de referência (por exemplo: "guarda isso no rascunho", "deixa essa ideia anotada"). Responda em português (pt-BR).

## Onde
- Arquivo: Google Doc `rascunho-ideias` (id <ID_DOC_RASCUNHO_IDEIAS>), na pasta `bitcoin-pessoal > data-base > docs` (id <ID_PASTA_DOCS>) do Google Drive. Se o id não abrir, procure o Doc pelo nome nessa pasta.
- Leia com o conector do Google Docs (read_doc) e edite com update_doc: insertText com endOfSegmentLocation vazio acrescenta no fim; replaceAllText também funciona. Não recrie o arquivo.
- Se o Doc não existir, crie-o na pasta docs com as seções Dashboard e Modelos de referência.

## Passos
1. Identifique a ideia na conversa: o que é, por que ficou de fora e, se houver, o modelo ou exemplo de referência. Se não estiver claro qual ideia guardar, pergunte com um card de decisão (menu de opções).
2. Leia o arquivo atual para não duplicar. Se a ideia já existir, atualize a entrada em vez de repetir.
3. O Doc tem as seções Dashboard e Modelos de referência (crie outra seção por tema quando precisar). Acrescente a entrada nova, nunca apagando as anteriores: uma ideia vai logo antes da seção Modelos de referência (ache o ponto com read_doc) e um modelo vai no fim. Campos de cada entrada: título, Guardada em (AAAA-MM-DD), Origem (de qual conversa veio), O que é (uma ou duas frases), Por que ficou de fora (a razão dada pelo dono) e Para aplicar (o que seria preciso para usar a ideia no futuro). O texto inserido entra sem formatação: aplique estilo de título (HEADING_3) no título e negrito nos rótulos, ou aceite texto simples.
4. Releia o arquivo para conferir que a entrada foi gravada.
5. Responda em uma linha: o título guardado e o caminho do arquivo.

## Regras
- Não aplique a ideia na planilha nem nos arquivos de configuração; apenas guarde.
- Não invente ideias: guarde só o que foi discutido.
- Escreva em português, curto, sem jargão.