/**
 * t20-theme-overhaul — main entry point
 *
 * T20-style cinematic dice overlay + chat / sheet redesign for the Tormenta20
 * system. Intercepts T20 roll messages (perícias, resistências, ataques,
 * iniciativa) and displays a full-screen animated overlay with the roll
 * result. Cross-client coordination uses socketlib.
 */

import { MODULE_ID, SYSTEM_ID } from "./constants";
import { effectiveDevotionName, isDevotedTo } from "./divindades/effective-devotion";
import { setupPowerCombos } from "./power-combos/index";
import { setupDwarfPowers } from "./anao/index";
import { setupGuardUpgrade } from "./guarda/index";
import { setupCruzadoProficiencies } from "./cruzado/proficiencies";
import { setupTheme } from "./theme/index";
import { setupIntegration } from "./integration/index";
import { setupDialogStyling } from "./dialogs/t20-dialog";
import { setupChatStyling } from "./chat/chatStyles";
import { setupHiddenTest } from "./hidden-test/index";
import { setupAutoDamage } from "./auto-damage/index";
import { setupSpellResistance } from "./spell-resistance/index";
import { setupBuffApply } from "./buff-apply/index";
import { setupWeaponAETransfer } from "./weapon-ae-transfer/index";
import { setupMedalhaoAfiado } from "./medalhao-afiado/index";
import { setupKiaiDivino } from "./kiai-divino/index";
import { setupGritoKiai } from "./grito-kiai/index";
import { setupDisparoSublime } from "./disparo-sublime/index";
import { setupDeformidade } from "./deformidade/index";
import { setupTormentaRollData } from "./armamento-aberrante/tormenta-count";
import { setupExtendedMeleeReach } from "./armamento-aberrante/extended-reach";
import { setupBriga } from "./briga/index";
import { setupAreaSpells } from "./area-spells/index";
import { diagnoseAuras } from "./area-spells/aura-sagrada";
import { setupSkillsMenu } from "./ui/skills-menu";
import { setupCharacterBuilder } from "./character-builder";
import { setupSheetRedesign } from "./sheet/index";
import { setupEncounterRoller } from "./encounter-roller/index";
import { setupTreasure } from "./treasure/index";
import { setupSheetLog } from "./sheet-log/index";
import { setupAnimPresets, captureActorAnimations } from "./anim-presets/index";
import { setupHerancaDraconica } from "./heranca-draconica/index";
import { setupQareenResistance } from "./heranca-draconica/qareen";
import { setupLinhagemDraconica } from "./linhagem-draconica/index";
import { setupCoragemLiquida } from "./coragem-liquida/index";
import { setupTradicaoPerdida } from "./tradicao-perdida/index";
import { setupBaforada } from "./baforada/index";
import { setupVelocidade } from "./velocidade/index";
import { setupMenteDivina } from "./mente-divina/index";
import { setupMiasma } from "./miasma/index";
import { patchT20SpellCDFormula } from "./t20-fixes/spell-cd-formula";
import { setupSchoolSpecialist } from "./especialista-em-escola";
import { setupSpellPowers } from "./spell-powers";
import { setupLineageSpellPowers } from "./spell-powers/lineages";
import { patchT20WeaponUpgradeLabels } from "./t20-fixes/weapon-upgrade-always-active";
import { setupOnUseForeignDieDano } from "./t20-fixes/onuse-foreign-die-dano";
import { setupEstiloDisparoDano } from "./t20-fixes/estilo-disparo-dano";
import { setupAcuidadeArma } from "./t20-fixes/acuidade-arma";
import { setupManoplaUpgrades } from "./t20-fixes/manopla-upgrades";
import { setupAjustadaFix } from "./t20-fixes/ajustada-upgrade";
import { setupPoderosoUpgrade } from "./t20-fixes/poderoso-upgrade";
import { setupEnergeticoUpgrade } from "./t20-fixes/energetico-upgrade";
import { setupNpcEquipadoFix } from "./t20-fixes/npc-equipado";
import { setupBackpackCapacityRule } from "./t20-fixes/backpack-capacity";
import { setupNpcCombat } from "./npc-combat";
import { setupNpcNecromancy } from "./npc-necromancy";
import { setupEssenciaMana } from "./essencia-mana/index";
import { setupDivindades } from "./divindades/index";
import { setupAdamante } from "./adamante/index";
import { setupCruzado, grantAlmaGuerreira, diagnoseCruzado } from "./cruzado/index";
import { setupCapanga } from "./capanga/index";
import { setupFlanking } from "./flanking";
import { setupMagimarcialista } from "./magimarcialista";
import { setupAspiranteHeroi } from "./aspirante-heroi/index";
import { setupVenenoAprimorado } from "./veneno-aprimorado/index";
import { setupAdagaNoturna } from "./adaga-noturna/index";
import { setupAtaqueFurtivo } from "./ataque-furtivo/index";
import { setupEscudoLeve } from "./escudo-leve/index";
import { setupArmamentoAberrante } from "./armamento-aberrante/index";
import { setupTormentaScenePowers } from "./armamento-aberrante/scene-powers";
import { setupEconomiaHabilidade } from "./economia-habilidade/index";
import { setupInspiracao } from "./inspiracao/index";
import { setupBolsaDePo } from "./bolsa-de-po/index";
import { setupStaffOfPower } from "./cajado-do-poder";
import { setupPresenteDeWynlla } from "./atlas/wynlla";
import { setupConcentracaoCombate } from "./concentracao-combate/index";
import { setupOrientacaoDivina } from "./orientacao-divina/index";
import { setupIniciativaBuff } from "./iniciativa-buff/index";
import { setupGolpePessoal } from "./golpe-pessoal/index";
import { setupMembrosExtras } from "./membros-extras/index";
import { setupPocoesPergaminhos } from "./pocoes-pergaminhos/index";
import { setupAlchemy } from "./alchemy";
import { setupSlipperyArea } from "./alchemy/slippery-area";
import { setupNewSceneGrid } from "./scene-grid";
import { setupTemeroso } from "./alchemy/temeroso";
import { setupProeficiencia } from "./t20-fixes/proficiencia";
import { setupTokenVisibility } from "./token-visibility";
import { setupReactions } from "./reactions";
import { setupCounterspell } from "./counterspell";
import { setupDurationManager } from "./duration-manager/index";
import { setupEmChamas } from "./conditions/em-chamas";
import { registerFooterHud, setupFooterHud } from "./hud/index";
import { setupVaeIntegration } from "./hud/vae-sync";
import { registerT20OverhaulTab } from "./ui/T20OverhaulTab";
// Side-effect import: src/socket/index.ts registers the `socketlib.ready`
// listener at top-level. This MUST happen at module load (before Foundry's
// `init` hook fires) because socketlib emits the hook from its own `init`
// listener; depending on module load order, registering the listener inside
// our own `init` would be too late and the hook would never call us.
import "./socket/index";
import { log, warn } from "./utils/logging";

// Penalidade por não-proficiência (arma −5 / armadura em perícias For-Des).
// Registrada no top-level para poder instalar os patches no hook `init` — ANTES
// da primeira preparação dos atores (ver nota em t20-fixes/proficiencia.ts).
setupProeficiencia();

// Ajustada: patch de prepareDerivedData do item também precisa entrar no `init`
// (a penalidade corrigida tem que valer já na primeira preparação do mundo).
setupAjustadaFix();
setupDwarfPowers();
setupCruzadoProficiencies();
setupGuardUpgrade();

// Defesa de Ameaças: NPC com armadura `equipado:true` mas `equipado2.slot:0`
// não somava a armadura na Defesa com equipmentSlots ON. Patch no init idem.
setupNpcEquipadoFix();
setupBackpackCapacityRule();
setupTormentaRollData();
setupExtendedMeleeReach();

// ── Init: sanity checks ───────────────────────────────────────────────────────

Hooks.once("init", () => {
    log(`Initializing v${getModuleVersion()}`);

    if (game.system.id !== SYSTEM_ID) {
        warn(
            `This module is designed for the "${SYSTEM_ID}" system, ` +
                `but the active system is "${game.system.id}". ` +
                `The module will remain inactive.`,
        );
        return;
    }

    // Precisa rodar aqui (init), ANTES de Game#initializeUI() instanciar
    // ui.hotbar a partir de CONFIG.ui.hotbar — no hook `setup` seria tarde.
    registerFooterHud();
    // Mesma exigência de timing — CONFIG.ui/Sidebar.TABS precisam da entrada
    // "t20Overhaul" ANTES de Game#initializeUI() instanciar ui.sidebar.
    registerT20OverhaulTab();
});

// ── Setup: wire up roll integration and dialog styling ────────────────────────

Hooks.once("setup", () => {
    if (game.system.id !== SYSTEM_ID) return;
    setupTheme();           // PRIMEIRO — tokens CSS disponíveis para os demais
    setupIntegration();
    setupDialogStyling();
    setupChatStyling();
    setupHiddenTest();
    setupAutoDamage();
    setupSpellResistance();
    setupBuffApply();
    setupWeaponAETransfer();
    setupMedalhaoAfiado();
    setupKiaiDivino();
    setupGritoKiai();
    setupDisparoSublime();        // Caçador: Percepção vs CD + crítico automático no ataque com arco
    setupDeformidade();           // Lefou: modal de escolha de perícias (+2) ao adicionar Deformidade
    setupBriga();                 // Lutador: escala o dano do ataque desarmado pela tabela de Briga
    setupHerancaDraconica();      // Dracônico: Herança (RD elemental + tipo monstro) + Escamas (+2 Def, RD→10)
    setupQareenResistance();
    setupLinhagemDraconica();     // Linhagem Dracônica (Básica/Aprimorada/Superior): elemento único + PV/RD/imunidade + onuse −1 PM/+1 por dado
    setupCoragemLiquida();        // Coragem Líquida (Bucaneiro): 1d4 no início do turno; no 1 → beber (popup) ou Pasmo 1 rodada
    setupTradicaoPerdida();       // Tradição Perdida: PM pelo atributo escolhido (+ Aprimorada: CD de conjuração)
    setupBaforada();              // Baforada Dracônica: sopro elemental (gasta PM → Nd10 + Reflexos CD Con)
    setupOnUseForeignDieDano();   // corrige bônus de dano on-use com face de dado diferente da base
    setupEstiloDisparoDano();     // Estilo de Disparo aplica @des em armas de disparo (ex: Arco de Guerra)
    setupAcuidadeArma();          // Acuidade com Arma aplica @des no dano de armas leves/arremesso
    setupManoplaUpgrades();       // Manopla exibe aprimoramentos de arma (weaponUpgrades) na aba enhancements
    setupAdamante();              // Material Adamante: arma (+1 passo de dano), armadura/escudo (RD), esotérico (reroll 1s)
    setupPoderosoUpgrade();       // Poderoso (esotérico): +1 CD via AE em attributes.cd + migração
    setupEnergeticoUpgrade();     // Energético (esotérico): custo undefined → "0" (evita a magia virar truque) + migração
    setupEssenciaMana();          // Essência de Mana: consumível recupera 1d4 PM ao usar + consome 1 dose
    setupDivindades();            // Divindades: item arrastável → modal de poderes concedidos + complicação O&R + automações Aharadak/Nimb
    setupCruzado();               // Classe Cruzado: Presente dos Deuses (checkbox), Alma Guerreira, Oração Marcial, Guerreiro Santificado
    setupCapanga();               // Capanga: efeitos condicionais, primeira rodada e exclusão com Ladino
    setupFlanking();              // Flanquear: opção +2 em todo diálogo com teste de ataque, inclusive NPC
    setupAspiranteHeroi();        // Aspirante a herói (Atlas de Arton): escolhe atributo e aplica +1 ao adicionar o poder
    setupVenenoAprimorado();      // Medusa: Natureza Venenosa passa de 1d12 para 2d12 PV (passivo racial)
    setupAdagaNoturna();         // Tenebra: 1 PM por arma, +1d6 de frio pela cena
    setupAtaqueFurtivo();        // Ladino: furtivo por nível; Assassinar no primeiro dano ao alvo analisado
    setupEscudoLeve();            // Escudo Leve: ocupa o antebraço (mão livre p/ objeto/arma/desarmado 2 mãos)
    setupArmamentoAberrante();    // Armamento Aberrante (Tormenta): seletor de arma orgânica (dano +1 passo/2 poderes), dura a cena
    setupTormentaScenePowers();
    setupEconomiaHabilidade();    // Economia de Habilidade: reduz −1 PM de um poder escolhido (mín. 1); restaura ao remover
    setupInspiracao();            // Inspiração do Bardo: dialog reformulado + auto-apply (perícia/dano/Defesa/PV temp) + Gaita/Adamante
    setupBolsaDePo();             // Bolsa de Pó: 2 PM reservados aos aprimoramentos de magias enc/ilu
    setupStaffOfPower();
    setupPresenteDeWynlla();       // Atlas: desconto de aprimoramentos e marcação regional na cena
    setupConcentracaoCombate();   // Concentração de Combate: vantagem no ataque (+tiers: desvantagem/alvos/+10 Def-Refl)
    setupOrientacaoDivina();      // Orientação Divina: vantagem em teste de perícia (+tiers: escopo por atributo/grupo, alvos múltiplos)
    setupIniciativaBuff();        // Iniciativa pelo tracker oferece Efeitos de Uso de perícia (Audácia, Engenhosidade, ...)
    setupGolpePessoal();          // Golpe Pessoal (guerreiro): build de efeitos + uso com PM + injeção no ataque + pós-dano
    setupMembrosExtras();         // Membros Extras (Tormenta): 2 patas insetoides reais, ataque extra (2 PM cada) ao Agredir c/ outra arma, 1x/rodada
    setupPocoesPergaminhos();     // Poções/Pergaminhos: usar importa+conjura a magia real (compêndio pocoes-pergaminhos) + identificação (Misticismo/Visão Mística)
    setupMagimarcialista();      // Cadência, Bravado, Magificação e escolas da classe
    setupSchoolSpecialist();
    setupSpellPowers();
    setupLineageSpellPowers();
    setupAlchemy();
    setupSlipperyArea();
    setupTemeroso();
    setupSkillsMenu();   // antes de area-spells: estes registram ações no menu
    setupCharacterBuilder();
    setupNewSceneGrid();
    setupAreaSpells();
    setupVelocidade();            // Velocidade: sustain automático (1 PM/turno) + cancelar via skills-menu
    setupMenteDivina();           // Mente Divina: alvo escolhe o atributo via pop-up (aprimoramentos cobertos)
    setupMiasma();                // Miasma Mefítico: trevas (tipoDano) + Truque (pó de ônix, morte/imunidade/+2 CD)
    setupSheetRedesign();
    setupPowerCombos();
    setupEncounterRoller();   // botão GM na toolbar: rolar encontro aleatório
    setupTreasure();          // botões GM (toolbar + ficha de ameaça): gerar tesouro + consulta
    setupSheetLog();          // GM: log de auditoria de alterações de ficha (Journal)
    setupTokenVisibility();   // GM: escolher por checklist quais jogadores veem cada token
    setupReactions();         // Reações de defesa: bloquear ataque elevando a Defesa (Armadura Arcana etc.)
    setupCounterspell();      // Contramágica: janela GM no cast → Misticismo vs CD → anula a magia
    setupDurationManager();   // Gerencia duração (rodadas/cena/dia/sustentada) de buffs e condições em combate
    setupEmChamas();          // Condição Em Chamas: 1d6 de fogo no início do turno da criatura
    setupAnimPresets();       // Memória de animações de skills (Automated Animations): oferece aplicar ao adicionar
    setupFooterHud();         // HUD de rodapé (substitui a hotbar nativa) — orbes PV/PM, perícias/poderes/magias/inventário/macros
    setupVaeIntegration();    // Suprime, no painel flutuante do "Visual Active Effects" (terceiros), os itens já mostrados na nossa Barra de Buffs & Condições
    setupNpcCombat();
    setupNpcNecromancy();

});

// ── Ready: expose diagnostic API + confirm everything loaded ──────────────────

Hooks.once("ready", () => {
    if (game.system.id !== SYSTEM_ID) return;
    // Patch global do T20: fórmula de CD de magia/consumível.
    // Tem que rodar no ready (depois de game.tormenta20 estar inicializado).
    patchT20SpellCDFormula();
    // Patch global do T20: labels de crítico (ficha) refletem AEs `upgrade`
    // (Precisa, Certeira, etc.). Não modifica system.criticoM — só labels.critico,
    // evitando dupla aplicação com o applyOnUseEffects que roda durante o roll.
    patchT20WeaponUpgradeLabels();

    // API de diagnóstico — útil quando algo parece quebrado em mesa.
    // Uso: `game.modules.get("t20-theme-overhaul").api.diagnoseAuras()`
    const mod = game.modules.get(MODULE_ID) as
        | (FoundryModule & { api?: Record<string, unknown> })
        | undefined;
    if (mod) {
        (mod as unknown as { api: Record<string, unknown> }).api = {
            diagnoseAuras,
            captureActorAnimations,
            cruzadoGrantAlmaGuerreira: grantAlmaGuerreira,
            diagnoseCruzado,
            effectiveDevotionName,
            isDevotedTo,
        };
    }
    log("Pronto — overlay cinemático de dados Tormenta20 ativo.");
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function getModuleVersion(): string {
    return game.modules.get(MODULE_ID)?.version ?? "unknown";
}
