# HawkEye

Um sistema de monitoramento de alterações pontuais em websites, rodando Node.js, Puppeteer, Redis (BullMQ), e Docker.

## Arquitetura
Consiste em dois serviços principais e um servidor Redis:
- **Bot Service**: Escuta comandos no Discord (ex: `/monitor`) e agenda as tarefas.
- **Worker Service**: Processa a fila, abre a página Web via Puppeteer Stealth, avalia alterações baseadas em Hash MD5 do conteúdo selecionado (CSS), e avisa via webhook no Discord enviando as screenshots.
- **Redis**: Fila (BullMQ) + Cache do último Hash MD5 para evitar notificações duplicadas.

## Requisitos
- Docker & Docker Compose
- Node.js (se for rodar localmente sem Docker)
- Token de Bot do Discord

### Criando o Bot no Discord e Permissões Necessárias
1. Acesse o [Discord Developer Portal](https://discord.com/developers/applications) e crie uma nova aplicação.
2. Vá na aba **Bot** e adicione um bot. Copie o `Token` gerado.
3. Vá na aba **OAuth2 > URL Generator**.
4. Em **Scopes**, selecione:
   - `bot`
   - `applications.commands` (Essencial para criar os Slash Commands, como o `/monitor`).
5. Em **Bot Permissions**, selecione (opcional, o reply de slash command costuma funcionar sem permissões extras, mas é viável ter):
   - `Send Messages`
   - `View Channels`
6. Copie a URL gerada no final da página, cole no navegador e adicione o bot ao seu servidor.

## Variáveis de Ambiente (.env)
Crie um arquivo `.env` na raiz do projeto contendo as seguintes variáveis:
```env
# Discord Token (para o bot registrar os slash commands e ler interações)
DISCORD_TOKEN=seu-token-aqui
```

## Como Usar
Para iniciar o sistema via Docker Compose:
```bash
docker-compose up -d --build
```
Isso vai subir as 3 instâncias: `redis`, `bot` e `worker`.

## Parâmetros da Fila
O Bot envia trabalhos contendo:
- `url`: A URL a ser monitorada.
- `selector`: Seletor CSS para extrair o conteúdo a ser validado via Hash.
- `webhookUrl`: URL do Discord Webhook para receber as capturas de tela quando houver atualização.
