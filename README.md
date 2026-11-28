# CodeMapa

Gere um HTML navegável com os módulos, classes e relações de um repositório. Use o mesmo índice no Claude Code ou no Codex para localizar os arquivos que respondem a uma pergunta sobre o projeto.

## Comece aqui

Requer Node.js 20 ou mais recente. Git é opcional. O scanner tem zero dependências npm.

Com este repositório baixado, rode na pasta do CodeMapa:

```sh
node cli.mjs scan --root "/caminho/do/projeto"
```

Abra o arquivo `.codemapa/index.html` do projeto. O relatório funciona offline. A busca global encontra tópicos, caminhos e símbolos. Cada tópico mostra arquivos, dependências entre módulos, herança e implementação inferidas. Nas relações, siga os caminhos dos símbolos até os arquivos correspondentes.

Se preferir um comando disponível no terminal em qualquer pasta, rode `npm install -g .` na pasta do CodeMapa. Na raiz do projeto a mapear:

```sh
codemapa scan
codemapa find "UserService" --limit 5
```

## Claude Code e Codex

Para gerar tópicos por funcionalidade, como **Cadastro de usuários**, use um dos comandos abaixo na raiz do projeto, com o respectivo CLI instalado e autenticado:

```sh
codemapa scan --ai codex
codemapa scan --ai claude
```

O scanner gera o relatório local primeiro. A etapa de IA faz uma chamada opcional usando uma amostra de nomes de arquivos e símbolos de até 12 tópicos, limitada a 7.200 caracteres de metadados. A amostra vai ao provedor selecionado e pode consumir a cota da sua conta. A chamada é feita fora do repositório. Rode `codemapa scan` para atualizar o mapa com o cache local e as sugestões já salvas. Para revisar ou remover as sugestões, edite ou apague `.codemapa/topics.ai.json` e gere o mapa de novo.

Para enriquecer um assunto específico na sessão que você já está usando, peça ao agente: “Execute `codemapa brief usuários` e siga as instruções para nomear esse módulo”. O prompt pede confirmação de hipóteses em poucos arquivos. Rode `codemapa init` para acrescentar uma instrução curta de consulta ao `AGENTS.md` e ao `CLAUDE.md` existentes. O agente passa a poder usar `codemapa find` em sessões futuras. A busca retorna até seis arquivos por padrão e limita a saída inteira a 7.200 caracteres, excluindo a quebra de linha final. [Instruções do Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md) · [Memória do Claude Code](https://code.claude.com/docs/en/memory)

### Tópicos definidos pelo time

Crie `codemapa.config.json` na raiz do projeto. Caminhos podem apontar para um arquivo ou para uma pasta. Vários caminhos podem fazer parte do mesmo tópico. As definições do time têm prioridade sobre as sugestões de IA.

```json
{
  "topics": [
    {
      "title": "Cadastro de usuários",
      "paths": ["apps/api/src/users", "apps/web/src/signup"],
      "description": "Valida o cadastro e apresenta o formulário de registro.",
      "keywords": ["usuário", "users", "signup", "registro"]
    }
  ]
}
```

## Escala e cobertura

- Em repositórios Git, usa arquivos rastreados e arquivos novos que passam pelo `.gitignore`. Fora do Git, percorre os diretórios localmente. Pastas comuns de dependências e build são excluídas em ambos os modos.
- Cada arquivo elegível é indexado. A extração de símbolos usa padrões de código e se limita a fontes de até 1 MiB. O relatório também inventaria extensões sem extração. O cache reaproveita os símbolos de arquivos com tamanho e datas de modificação inalterados.
- A extração é heurística. A resolução de imports cobre principalmente caminhos locais de JavaScript, TypeScript, Python e includes locais. Aliases, macros, tipos dinâmicos e algumas construções multilinha podem ficar de fora. Use o arquivo fonte para confirmar uma relação antes de editar.
- O HTML é autocontido. A lista renderiza 30 arquivos por vez e o diagrama pagina as relações em grupos de 12. Os símbolos são carregados no HTML como metadados, sem o conteúdo dos arquivos.

`node --test` executa os testes. O código é distribuído sob a licença MIT.
