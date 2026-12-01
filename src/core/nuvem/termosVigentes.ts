import type { TermosVigentes } from "./termos";

// **Os textos em vigor da política de privacidade e dos termos de uso.**
//
// `null` desliga tudo: o cadastro não pede aceite e as páginas /privacidade e
// /termos não existem. Com o texto, o aceite é pedido (passo 9.9.4).
//
// Origem: o rascunho de `docs/rascunho-politica-e-termos.md`, montado em
// 01/12/2026 a partir do que o sistema faz de verdade, das fontes oficiais do
// Firebase, do Google Cloud e da Vercel, e das decisões da mantenedora, que
// autorizou pôr no código em 01/12/2026. A Combogó UNICAP como responsável
// pelos dados foi confirmada pelo coordenador dela (Rennan) em 01/12/2026, depois
// de levantada a dúvida de ela ser projeto de extensão da UNICAP. Ficou fora do
// texto o tempo exato dos registros da Vercel, que depende do plano.
//
// Para mudar o texto:
// 1. Editar aqui, seção por seção, em parágrafos (sem HTML).
// 2. `versao`: um nome novo a cada mudança ("2027-01-10", por exemplo). Quem
//    aceitou a versão anterior vê a tela de aceitar de novo.
// 3. Rodar `npm test`: `termos.test.ts` confere a forma.
export const TERMOS_VIGENTES: TermosVigentes | null = {
  versao: "2026-12-01",
  vigenteDesde: "2026-12-01",
  privacidade: {
    titulo: "Política de privacidade",
    secoes: [
      {
        titulo: "Quem somos",
        paragrafos: [
          "O AURA (Ambiente Unificado de Revisão Acadêmica) é desenvolvido pela Combogó UNICAP, projeto de extensão do curso de Jogos Digitais da Universidade Católica de Pernambuco. A Combogó UNICAP é a responsável pelos seus dados no AURA.",
          "Para qualquer assunto sobre os seus dados, escreva para combogounicap@gmail.com.",
        ],
      },
      {
        titulo: "Que dados guardamos",
        paragrafos: [
          "Da sua conta: nome, e-mail e senha. A senha é guardada pelo serviço de contas do Google (Firebase Authentication); nós não temos acesso a ela. Esse serviço também registra se o e-mail foi confirmado, as datas de criação da conta e do último acesso, e o navegador e o endereço IP usados no cadastro e na entrada, para proteger as contas contra abuso.",
          "Dos seus trabalhos: o texto, os dados da capa e da folha de rosto, as referências, as imagens das figuras, as versões que você nomeia no histórico e os modelos de instituição que você salva.",
          "Do seu aceite: a versão desta política e dos termos de uso que você aceitou, e a data.",
          "Os trabalhos podem ter dados de outras pessoas, como os nomes do orientador e da banca. Eles servem só para montar o seu trabalho; ao incluí-los, você é responsável por usá-los no seu trabalho acadêmico.",
          "No seu navegador, e não na nuvem, ficam uma cópia dos trabalhos, as versões automáticas do histórico (que nunca vão para a nuvem) e preferências da tela, como a largura das colunas.",
        ],
      },
      {
        titulo: "Para que usamos",
        paragrafos: [
          "Para guardar os seus trabalhos e deixá-los iguais em todos os computadores em que você entra; para identificar a sua conta e protegê-la contra abuso; e para enviar as mensagens de confirmação de e-mail e de troca de senha.",
          "Não vendemos nem compartilhamos os seus dados para publicidade. O AURA não tem anúncios, nem ferramentas de análise de uso, nem cookies de rastreamento.",
          "Hoje o AURA não envia o seu texto a serviços de inteligência artificial. Se isso mudar, esta política será atualizada antes, e você será avisado.",
        ],
      },
      {
        titulo: "Onde ficam e quem tem acesso",
        paragrafos: [
          "Os seus trabalhos ficam no Google Firebase, num servidor em São Paulo, e vão direto do seu navegador para lá.",
          "Os dados da sua conta são processados pelo Google Firebase em centros de dados nos Estados Unidos.",
          "O site é hospedado pela Vercel, com servidores nos Estados Unidos. Ela recebe os pedidos de página do seu navegador, com o endereço IP e o tipo de navegador, e guarda registros técnicos desses acessos por pouco tempo, conforme a política dela. Os seus trabalhos não passam pela Vercel.",
          "Por isso, parte dos seus dados é tratada fora do Brasil, pelo Google e pela Vercel, que prestam esses serviços ao AURA.",
          "Cada conta só consegue ler e gravar os próprios dados. A conta administrativa da Combogó no Firebase tem acesso técnico ao banco de dados e, por isso, consegue ver os trabalhos guardados. Esse acesso só é usado para manter o serviço funcionando, quando você pedir ajuda, ou quando a lei exigir.",
        ],
      },
      {
        titulo: "Por quanto tempo",
        paragrafos: [
          "Os seus dados ficam guardados enquanto a sua conta existir.",
          "Quando você exclui a conta, apagamos da nuvem os trabalhos, as versões, as imagens, os modelos e o registro do aceite, e também a cópia do navegador em que você fez a exclusão. O Google remove o que restar das cópias de segurança em até 180 dias. Os endereços IP registrados no cadastro e na entrada são guardados pelo Google por algumas semanas.",
        ],
      },
      {
        titulo: "Seus direitos",
        paragrafos: [
          "Pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você pode, entre outros direitos:",
          'ver e baixar todos os seus dados, em "Minha conta", no botão "Baixar meus dados", num arquivo que se abre sem o AURA;',
          "corrigir os seus dados, editando-os no próprio AURA;",
          'excluir a sua conta e tudo o que está nela, em "Minha conta", no botão "Excluir minha conta";',
          "pedir informações sobre o uso dos seus dados, pelo e-mail combogounicap@gmail.com.",
        ],
      },
      {
        titulo: "Mudanças nesta política",
        paragrafos: [
          "Se esta política mudar, você verá o texto novo ao entrar no AURA e precisará aceitá-lo para continuar usando a conta.",
        ],
      },
    ],
  },
  termos: {
    titulo: "Termos de uso",
    secoes: [
      {
        titulo: "O que é o AURA",
        paragrafos: [
          "O AURA é uma ferramenta gratuita de formatação, revisão e organização de trabalhos acadêmicos pelas normas da ABNT, desenvolvida pela Combogó UNICAP. O AURA não escreve o seu trabalho: a autoria do texto é sua.",
        ],
      },
      {
        titulo: "Sua conta",
        paragrafos: [
          "Use um e-mail que seja seu e confirme-o pela mensagem que enviamos. Sem a confirmação, os trabalhos ficam só no navegador.",
          "Você é responsável por guardar a sua senha, com pelo menos 8 caracteres. Cada conta é de uma pessoa.",
        ],
      },
      {
        titulo: "Seus trabalhos",
        paragrafos: [
          "O que você escreve no AURA é seu. A Combogó UNICAP não reivindica nenhum direito sobre os seus trabalhos: só os guarda e os processa para que o AURA funcione, como descrito na Política de privacidade.",
        ],
      },
      {
        titulo: "O que o AURA confere, e o que não",
        paragrafos: [
          "A conferência das normas da ABNT é feita por regras fixas e aponta o que encontra; ela não garante que o trabalho será aceito. Confira sempre com o seu orientador e com as regras da sua instituição, que podem ter exigências próprias.",
          "A prévia paginada é uma aproximação. A paginação real (quebras de página e numeração) é a do arquivo .docx exportado, aberto no Word.",
        ],
      },
      {
        titulo: "Uso permitido",
        paragrafos: [
          "Não use o AURA para guardar ou divulgar conteúdo ilegal, para tentar acessar a conta ou os dados de outra pessoa, nem para prejudicar o funcionamento do serviço, por exemplo com cadastros automáticos ou uso excessivo.",
          "Podemos suspender a conta de quem descumprir estes termos, avisando pelo e-mail da conta.",
        ],
      },
      {
        titulo: "Disponibilidade e responsabilidade",
        paragrafos: [
          "O AURA é gratuito e está em desenvolvimento: funções podem mudar, e o serviço pode ficar fora do ar. O espaço gratuito da nuvem é dividido entre todos os usuários, e pode haver momentos em que a nuvem não aceita gravações; nesses casos, o trabalho continua salvo no navegador. Mantenha uma cópia dos seus trabalhos importantes, exportando o .docx ou baixando os seus dados.",
          "O AURA é oferecido no estado em que está. Fazemos o possível para mantê-lo funcionando e para proteger os seus dados, mas não garantimos que ele funcione sem interrupções ou sem erros, nem que a conferência encontre todo desvio das normas. A avaliação do trabalho é da sua instituição de ensino, e não do AURA. Nada nestes termos afasta os direitos que a lei garante a você.",
        ],
      },
      {
        titulo: "Encerramento",
        paragrafos: [
          'Você pode excluir a sua conta quando quiser, em "Minha conta". Se o AURA for encerrado, avisaremos pelo e-mail da conta com pelo menos 3 semanas de antecedência, para você baixar os seus dados.',
        ],
      },
      {
        titulo: "Mudanças nestes termos",
        paragrafos: [
          "Se estes termos mudarem, você verá o texto novo ao entrar no AURA e precisará aceitá-lo para continuar usando a conta.",
        ],
      },
      {
        titulo: "Foro e contato",
        paragrafos: [
          "Questões sobre estes termos podem ser levadas ao foro do seu domicílio. Contato: combogounicap@gmail.com.",
        ],
      },
    ],
  },
};
