# Front Security — Coberturas

App separado do QTI Monitor (banco de dados próprio). Mesmos postos (QTHs) e mesmo layout.

## O que ele faz
- **QRAs por posto**: cadastrar, editar e excluir pela própria tela (aba 👥 QRAs ou "👤 + QRA" no card do posto).
- **Lista de QRAs**: busca por nome ou posto, mostrando o posto, o turno e o **próximo empenho** de cada um.
- **Alerta de folga**: lançar "fulano de folga no dia tal". O posto passa a alertar (piscar + som, igual ao QTI) até alguém ser escalado para cobrir.
- **QRA de cobertura**: escolher a vaga do dia (ex.: "🌙 Noturno par — titular: João") e quem cobre — da lista, um nome temporário, ou **"⏳ Ainda não sei"** para só criar o alerta (o posto pisca até você usar "👤 Definir QRA"). O app avisa se houver:
  - ⛔ **choque**: a pessoa já está empenhada no mesmo turno (como titular ou em outra cobertura);
  - ⚠️ **dobra**: empenho no turno anterior ou no posterior;
  - ⚠️ posto que não opera nesse turno.
- **Google Agenda**: botão 📅 em cada folga/cobertura abre o evento já preenchido.
- **Tempo real**: se um atualiza, todos veem (Firebase Realtime Database).

- **Tirar do posto**: o ✕ no nome do QRA (card do posto) ou "🚫 Tirar do posto" na lista. O QRA continua cadastrado como **reserva** e pode cobrir.
- **Fim de semana dos postos híbridos**: a partir de segunda-feira, todo turno de sábado/domingo sem ninguém (sem titular presente e sem cobertura) fica alertando (card piscando, seção no topo de "Folgas & Coberturas", som a cada 2 h) até ser preenchido.

## Turnos e vagas
- ☀️ **Diurno**: 07h–19h · 🌙 **Noturno**: 19h–07h (o noturno pertence ao dia em que começa).
- **Híbridos**: noturno de seg a sex entra às **17h** (sai 07h); sábado e domingo 19h–07h.
- **Alertas**: começam às **05:00** (diurno) e **17:00** (noturno) e duram até o fim do turno.
- **Feriados** (nacionais + São Paulo: 25/01, 09/07, Sexta-feira Santa, Corpus Christi etc.; Carnaval não entra): posto híbrido que tem diurno no sábado ou domingo e só noturno na semana vira **24h no feriado** de segunda a sexta (tem diurno 07h–19h e o noturno entra às 19h). O diurno do feriado fica alertando (🎉 feriado sem ninguém, com alarme no próprio dia) até lançar uma cobertura. Uma regra escolhida à mão no posto vale em qualquer feriado, inclusive sábado e domingo. Em cada posto híbrido dá para trocar a regra no campo **🎉 Feriado** (Automático, 24h, Diurno, Noturno, Folga ou Dia normal). Postos novos já nascem no Automático.
Cada posto tem uma **tabela de vagas** e cada vaga aceita **um QRA só** (para trocar, tire o atual com ✕):
- **24h**: Diurno par · Diurno ímpar · Noturno par · Noturno ímpar
- **Noturno**: Noturno par · Noturno ímpar
- **Híbrido**: Diurno seg–sex (se houver) · Diurno sábado · Diurno domingo · Noturno par · Noturno ímpar
- **Diurno**: Diurno par · Diurno ímpar (a vaga "Diurno todo dia" não é mais oferecida; quem trabalha todo dia fica nas duas, par e ímpar)
- **4x2**: Diurno 4x2 · Noturno 4x2 · Folguista 4x2

**4x2**: cada um trabalha 4 dias e folga 2 (ciclo de 6 dias). As folgas são informadas à mão no cadastro do posto (✏️): **1º dia de folga do Diurno** e **1º dia de folga do Noturno** (o 1º dos 2 dias; repete a cada 6 dias). Nenhuma data vem preenchida: enquanto a folga de um titular não for informada ele fica escalado todos os dias e a tabela avisa "folgas não definidas". O Folguista faz o diurno nas folgas do Diurno e o noturno nas folgas do Noturno. O cadastro mostra a prévia dos 6 dias e confere as datas: recusa quando os dois folgam no mesmo dia (o folguista ficaria nos dois turnos) e avisa quando o folguista dobraria (sai da noite e entra no dia); sem dobra = a 1ª folga do Noturno 2 ou 3 dias depois da 1ª do Diurno. Para trocar as folgas de forma definitiva, mude as datas no posto. Troca de um dia só entre dois QRAs: lance a cobertura no dia de cada um (o app acusa choque e dobra já considerando o 4x2). A tabela do posto mostra as próximas folgas de cada vaga. O posto 4x2 opera 24h todos os dias.

Par/ímpar = **12x36 alternado contínuo**: quem trabalha num dia folga no seguinte, sem exceção (quem trabalhou dia 31 folga dia 1). O nome da vaga segue os dias do mês: quando um mês termina no dia 31, as turmas invertem no dia 1 e o nome troca junto (quem era "Noturno par" em outubro aparece como "Noturno ímpar" em novembro, porque passa a trabalhar os dias ímpares). Uma semana antes da virada a tabela avisa ("ímpar a partir de 01/11"). Posto que ainda não abriu já mostra os nomes do mês em que começa. O selo "HOJE" na tabela mostra quem está de serviço.

**Virada de mês com dia 31**: quando faltam poucos dias para a inversão (ou o posto só começa depois dela), ao colocar alguém numa vaga par/ímpar o app pergunta se você está considerando a inversão. "Não" usa os dias pares/ímpares do mês que está acabando; "Sim" usa os dias pares/ímpares do mês seguinte. Cada opção mostra os dias reais que a pessoa vai trabalhar, e o choque/dobra é verificado já com a escala escolhida.

**Posto novo que ainda não abriu**: preencha "Começa a operar em" no cadastro do posto. Dá para montar a escala antes (ex.: dia 29 para um posto que abre dia 03); até essa data o posto não gera alerta nem choque de escala.
O "+ adicionar" da vaga já sabe o posto e o turno: basta escolher alguém da reserva ou digitar um nome novo.

**Escala dupla**: ao colocar numa vaga um QRA que já tem outra vaga (no mesmo posto ou em outro), o app pergunta "É ESCALA DUPLA?". Se houver choque de horário, recusa; se houver dobra (turno colado), avisa. Confirmando, o QRA aparece com o selo **2× ESCALA DUPLA** nas duas vagas e na lista, e qualquer cobertura para onde ele for mandado é verificada contra as duas escalas. O ✕ tira só aquela vaga.

**Senha para mexer em escala fixa**: adicionar alguém numa vaga ("+ adicionar"), tirar da vaga (✕), excluir um QRA que tem vaga, excluir um posto com QRAs fixos e restaurar backup pedem a **senha da equipe toda vez**. Ela é conferida pelo Firebase e o navegador não preenche sozinho. Folgas e coberturas continuam sem senha.

Num posto diurno, quem ainda está na antiga vaga "Diurno todo dia" continua aparecendo nela (e as linhas par/ímpar ficam escondidas); ao tirar com o ✕ a vaga some e sobram só Diurno par e ímpar.

## Alertas
- Card **pisca** (igual ao QTI) com "🚨 PRECISA DE COBERTURA" + data e turno sempre que houver folga sem cobertura nos próximos 7 dias ou turno de fim de semana vago em posto híbrido (a partir de segunda).
- Botão 📱 exporta para o WhatsApp: 🟢 titular · 🟡 cobertura · 🔴 sem cobertura · ⚪ ninguém escalado, mais a lista do que precisa de cobertura.
- **📱 → 🗂️ Escala geral**: todos os postos com quem está em cada vaga (par/ímpar, "todo dia" quando a mesma pessoa tem par e ímpar, dias escolhidos, sábado/domingo da semana, escala dupla com onde mais trabalha, vagas abertas), os **avulsos** dos próximos 7 dias (coberturas com quem está sendo coberto, pedidos a definir, folgas) e a **reserva**.

## Backup e restauração (💾)
- **A cada alteração** (posto, QRA, folga, cobertura) o app salva sozinho um backup no próprio banco, em `backups/`. Várias alterações seguidas em poucos segundos viram um backup só. Ficam **30 dias**, e as regras do banco não deixam apagar um backup antes disso.
- O botão **💾** mostra o **último backup diferente do que está no app agora** (botão "⏪ Restaurar o último backup") e a lista de todos, com data, hora, o que foi alterado e quantos postos/QRAs/coberturas/folgas tinha.
- Restaurar volta **postos, QRAs, folgas e coberturas** (não mexe em pagamentos, ADM nem procedimentos). Antes, o estado atual é salvo como "Antes de restaurar…", então dá para desfazer.
- **Se o banco inteiro sumir**: 💾 → "Restaurar de arquivo" e escolha um `coberturas_….json` de `Documentos\Front Security\backups-firebase` ou do Google Drive (`Meu Drive\Front Security\backups-firebase`). Esses arquivos vêm do backup do PC (12:00, 19:00 e ao entrar no Windows); ver `seguranca-firebase\LEIAME.md`.
- Um backup sem postos ou sem QRAs nunca é salvo nem restaurado.

## Configuração (uma vez)
1. Criar um projeto novo no [Firebase Console](https://console.firebase.google.com) (ex.: `front-security-coberturas`).
2. Criar o **Realtime Database** e, em **Regras**, publicar o conteúdo de `seguranca-firebase\regras-coberturas.json` (nunca `".read": true, ".write": true`).
3. Em ⚙️ Configurações do projeto → Seus apps → `</>` (Web), registrar o app e copiar o `firebaseConfig`.
4. Colar o `firebaseConfig` no app (⚙️). Os postos do QTI são importados automaticamente no primeiro acesso.

## Versão instalável e link antigo somente leitura
- **Só o app instalado altera**: `https://danielschiavolin.github.io/coberturas/instalavel/`. Usa o mesmo `app.js`, `style.css` e banco; só acrescenta manifest, ícones e um service worker que vale **só para a pasta `instalavel/`**.
- **O link antigo** (`https://danielschiavolin.github.io/coberturas/`) é **somente leitura**: mostra tudo em tempo real (postos, alertas, som, agenda, exportar para o WhatsApp), mas não tem botões de editar e qualquer gravação no banco é recusada (`READ_ONLY` em `app.js`). Ele também não salva backups (quem salva é quem altera).
- **Se o app instalado der problema** e for preciso editar pelo link antigo de novo: em `app.js` troque `const EDIT_ON_OLD_LINK = false;` por `true`, aumente a versão (`APP_VERSION` e `version.json`) e publique.
- Instalar: Android/Chrome → "Instalar app" · iPhone/Safari → Compartilhar → "Adicionar à Tela de Início" · PC (Chrome/Edge) → ícone de instalar na barra de endereço.
- `instalavel/index.html` é cópia do `index.html` com `<base href="../">`, manifest, ícones e o registro do service worker. **Enquanto for teste, toda mudança no `index.html` tem que ser repetida nele.**
- **Para tirar a versão instalável do ar**: primeiro libere a edição no link antigo (`EDIT_ON_OLD_LINK = true`, acima), depois copie `instalavel/sw-desligar.js` por cima de `instalavel/sw.js` e publique (não apague a pasta: o service worker já instalado continuaria lá). A tag `antes-do-instalavel` marca o código de antes desta mudança.

## Publicar uma versão nova
Ao publicar, aumente o número em `APP_VERSION` (app.js) **e** em `version.json` (o mesmo valor). Os apps abertos verificam a cada 5 minutos e se atualizam sozinhos.

## Conector do Claude (MCP)
A pasta `mcp/` tem um servidor MCP somente leitura para consultar a escala, a cobertura dos postos e as pendências pelo Claude (conector personalizado). Ele usa a lógica deste `app.js`, então depois de mudar o `app.js` publique o servidor de novo. Instalação e uso: `mcp/LEIAME.md`.
