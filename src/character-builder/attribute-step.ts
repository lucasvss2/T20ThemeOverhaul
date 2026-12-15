import { warn } from "@/utils/logging";
import { select, step, type StepOptions } from "./dialog";
import { ATTRIBUTES, ATTRIBUTE_COST, ATTRIBUTE_KEYS, ATTRIBUTE_POINT_BUDGET, attributeFromRoll, attributePointsRemaining,
    generateAttributeRolls, usesRolledAttributes, zeroAttributes, type Attribute, type AttributeRoll, type AttributeRollSet } from "./rules";

type AttributeValues = Record<Attribute, number>;

interface AttributeSelection {
    method: "points" | "rolls";
    points: Partial<AttributeValues>;
    assignments: Partial<AttributeValues>;
    rolled?: AttributeRollSet;
}

export function initialAttributeSelection(): AttributeSelection {
    return { method: "points", points: zeroAttributes(), assignments: {} };
}

const signed = (value: number) => value > 0 ? `+${value}` : String(value);
const pointOptions = [...ATTRIBUTE_COST].map(([score, cost]) => ({ value: String(score), label: `${signed(score)} (${cost} ${Math.abs(cost) === 1 ? "pt" : "pts"})` }));

function readChoices(data: FormData, prefix = ""): Partial<AttributeValues> {
    const choices: Partial<AttributeValues> = {};
    for (const attribute of ATTRIBUTE_KEYS) {
        const value = data.get(`${prefix}${attribute}`);
        if (typeof value === "string" && value !== "") choices[attribute] = Number(value);
    }
    return choices;
}

async function rollAttribute(record: Roll[]): Promise<AttributeRoll> {
    const roll = await new Roll("4d6kh3").evaluate();
    const dice = roll.dice[0]?.results;
    if (roll.total === null || !Number.isInteger(roll.total) || dice?.length !== 4) throw new Error("Resultado de rolagem inválido.");
    record.push(roll);
    return { total: roll.total, dice };
}

async function postAttributeRolls(record: Roll[]): Promise<void> {
    const rollMode = String(game.settings.get("core", "rollMode") ?? "roll");
    const groups = [
        { rolls: record.slice(0, ATTRIBUTE_KEYS.length), flavor: "Criação de personagem · Atributos" },
        { rolls: record.slice(ATTRIBUTE_KEYS.length), flavor: "Criação de personagem · Nova rolagem de atributos" },
    ];
    // Three sets of 4d6 fit within the default Dice So Nice limit per animation.
    const rollsPerMessage = 3;
    for (const { rolls, flavor } of groups) {
        for (let index = 0; index < rolls.length; index += rollsPerMessage) {
            const message = await ChatMessage.create({
                speaker: { alias: game.user?.name ?? "Criação de personagem" },
                flavor,
                rolls: rolls.slice(index, index + rollsPerMessage).map(roll => roll.toJSON()),
            }, { rollMode });
            if (!message) throw new Error("O Foundry não criou a mensagem da rolagem.");
        }
    }
}

function wireAttributeControls(root: HTMLElement, selection: AttributeSelection): () => void {
    const method = root.querySelector<HTMLInputElement>("[name=attributeMethod]")!;
    const points = root.querySelector<HTMLElement>("[data-attribute-points]")!;
    const remaining = points.querySelector<HTMLElement>("[data-points-remaining]")!;
    const rollPanel = root.querySelector<HTMLElement>("[data-attribute-rolls]")!;
    const trigger = rollPanel.querySelector<HTMLButtonElement>("[data-roll-attributes]")!;
    const status = rollPanel.querySelector<HTMLElement>("[data-attribute-roll-status]")!;
    const rolls = rollPanel.querySelector<HTMLElement>("[data-attribute-results]")!;
    const assignmentPanel = rollPanel.querySelector<HTMLElement>("[data-attribute-assignments]")!;
    const assignments = [...assignmentPanel.querySelectorAll<HTMLSelectElement>("select")];
    const form = method.form!;
    const errorBanner = root.querySelector<HTMLElement>(".builder-error")!;
    const cancellation = new AbortController();

    function showRemaining(): void {
        const balance = attributePointsRemaining(Object.values(readChoices(new FormData(form))));
        remaining.classList.toggle("builder-points-over-budget", balance !== undefined && balance < 0);
        if (balance === undefined) remaining.textContent = "Preencha os seis atributos para calcular o saldo.";
        else if (balance < 0) remaining.textContent = `Limite excedido em ${-balance} ${balance === -1 ? "ponto" : "pontos"}.`;
        else remaining.textContent = `${balance} ${balance === 1 ? "ponto restante" : "pontos restantes"}`;
    }

    function updateAvailableRolls(): void {
        const pool = selection.rolled?.results.map(result => String(attributeFromRoll(result.total))) ?? [];
        for (const field of assignments) {
            for (const item of field.options) {
                const available = pool.filter(value => value === item.value).length;
                const used = assignments.filter(other => other !== field && other.value === item.value).length;
                item.disabled = item.value !== "" && item.value !== field.value && used >= available;
            }
        }
    }

    function showRolls(): void {
        const generated = selection.rolled;
        if (!generated) return;
        const options = [...new Set(generated.results.map(result => attributeFromRoll(result.total)))].sort((a, b) => b - a);
        rolls.innerHTML = generated.results.map(result => {
            const dice = result.dice.map(die => die.active ? die.result : `<s aria-hidden="true">${die.result}</s><span class="builder-visually-hidden">${die.result} descartado</span>`).join(" · ");
            return `<li><strong>${signed(attributeFromRoll(result.total))}</strong><small>${result.total} nos dados · ${dice}</small></li>`;
        }).join("");
        assignments.forEach((field, index) => {
            field.replaceChildren(new Option("Selecione", ""), ...options.map(score => new Option(signed(score), String(score))));
            field.value = String(selection.assignments[ATTRIBUTE_KEYS[index]] ?? "");
        });
        const repeats = generated.rerolls;
        status.textContent = `Soma dos atributos ${signed(generated.sum)}${repeats ? ` · ${repeats} ${repeats === 1 ? "nova rolagem" : "novas rolagens"} do menor valor` : ""}.`;
        rolls.hidden = false;
        assignmentPanel.hidden = false;
        trigger.hidden = true;
        updateAvailableRolls();
    }

    method.addEventListener("change", () => {
        points.hidden = method.checked;
        rollPanel.hidden = !method.checked;
    });
    points.addEventListener("change", showRemaining);
    assignmentPanel.addEventListener("change", updateAvailableRolls);
    form.addEventListener("change", () => { errorBanner.hidden = true; });
    trigger.addEventListener("click", async () => {
        if (trigger.disabled || selection.rolled) return;
        trigger.disabled = true;
        status.textContent = "Rolando atributos…";
        try {
            const record: Roll[] = [];
            const result = await generateAttributeRolls(() => rollAttribute(record), cancellation.signal);
            if (cancellation.signal.aborted) return;
            selection.rolled = result;
            await postAttributeRolls(record).catch(error => {
                warn("Criador: falha ao publicar as rolagens dos atributos", error);
                if (!cancellation.signal.aborted) ui.notifications.warn("O Foundry não conseguiu publicar todas as rolagens de atributos no chat.");
            });
            if (cancellation.signal.aborted) return;
            const moveFocus = trigger === document.activeElement;
            errorBanner.hidden = true;
            showRolls();
            if (moveFocus && !rollPanel.hidden) assignments[0]?.focus();
        } catch (error) {
            if (cancellation.signal.aborted) return;
            warn("Criador: falha na rolagem dos atributos", error);
            status.textContent = "A rolagem falhou. Tente novamente.";
            trigger.disabled = false;
        }
    });
    showRemaining();
    showRolls();
    return () => cancellation.abort();
}

export function chooseAttributes(selection: AttributeSelection, options: Pick<StepOptions, "title" | "back" | "content" | "save" | "validate">,
    apply: (traits: AttributeValues) => void) {
    return step({ ...options,
        content: `<fieldset class="builder-attribute-switch"><legend>Método de geração</legend>
                <label class="builder-attribute-toggle">
                    <input type="checkbox" role="switch" aria-label="Dados" class="builder-visually-hidden" name="attributeMethod" value="rolls"${selection.method === "rolls" ? " checked" : ""}>
                    <span class="builder-toggle-points" aria-hidden="true">Pontos</span>
                    <span class="builder-toggle-track" aria-hidden="true"></span>
                    <span class="builder-toggle-dice" aria-hidden="true">Dados</span>
                </label>
            </fieldset>
            <section class="builder-attribute-method" data-attribute-points${selection.method !== "points" ? " hidden" : ""}>
                <p data-points-remaining role="status"></p>
                <div class="builder-grid">${ATTRIBUTE_KEYS.map(key => select(key, ATTRIBUTES[key], pointOptions, String(selection.points[key] ?? ""), { placeholder: "Selecione" })).join("")}</div>
            </section>
            <section class="builder-attribute-method" data-attribute-rolls${selection.method !== "rolls" ? " hidden" : ""}>
                <p>Role 4d6 para cada valor. O menor dado de cada rolagem é descartado.</p>
                <button type="button" data-roll-attributes>Rolar atributos</button>
                <p data-attribute-roll-status role="status"></p>
                <ul class="builder-dice-results" aria-label="Resultados das rolagens" data-attribute-results hidden></ul>
                <div class="builder-grid" data-attribute-assignments hidden>${ATTRIBUTE_KEYS.map(key => select(`roll-${key}`, ATTRIBUTES[key], [], "", { placeholder: "Selecione" })).join("")}</div>
            </section>${options.content}`,
        setup: root => wireAttributeControls(root, selection),
        save(data) {
            selection.method = data.get("attributeMethod") === "rolls" ? "rolls" : "points";
            selection.points = readChoices(data);
            selection.assignments = readChoices(data, "roll-");
            options.save?.(data);
        },
        validate(data) {
            const traits = selection.method === "points" ? selection.points : selection.assignments;
            const values = Object.values(traits);
            if (selection.method === "points") {
                const balance = attributePointsRemaining(values);
                if (balance === undefined || balance < 0) return `Escolha os seis atributos usando até ${ATTRIBUTE_POINT_BUDGET} pontos.`;
            } else {
                if (!selection.rolled) return "Role os atributos para obter seus seis valores.";
                if (!usesRolledAttributes(values, selection.rolled)) return "Distribua os seis resultados da rolagem entre os atributos.";
            }
            const error = options.validate?.(data);
            if (error) return error;
            apply(traits as AttributeValues);
        },
    });
}
