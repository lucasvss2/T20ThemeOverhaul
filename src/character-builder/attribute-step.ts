import { warn } from "@/utils/logging";
import { select, step, type StepOptions } from "./dialog";
import { ATTRIBUTES, ATTRIBUTE_COST, ATTRIBUTE_KEYS, ATTRIBUTE_POINT_BUDGET, attributeFromRoll, attributePointsRemaining,
    usesRolledAttributes, zeroAttributes, type Attribute } from "./rules";
import { pendingCreationAttributeRoll, requestCreationAttributeRoll, type CreationAttributeRoll } from "./attribute-rolls";

type AttributeValues = Record<Attribute, number>;
export type AttributeMethod = "points" | "rolls";

interface AttributeSelection {
    method: AttributeMethod;
    points: Partial<AttributeValues>;
    assignments: Partial<AttributeValues>;
    rolled?: CreationAttributeRoll;
}

export function initialAttributeSelection(method: AttributeMethod): AttributeSelection {
    return { method, points: zeroAttributes(), assignments: {}, rolled: method === "rolls" ? pendingCreationAttributeRoll() : undefined };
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

function wirePointControls(root: HTMLElement, form: HTMLFormElement): void {
    const points = root.querySelector<HTMLElement>("[data-attribute-points]")!;
    const remaining = points.querySelector<HTMLElement>("[data-points-remaining]")!;
    function showRemaining(): void {
        const balance = attributePointsRemaining(Object.values(readChoices(new FormData(form))));
        remaining.classList.toggle("builder-points-over-budget", balance !== undefined && balance < 0);
        if (balance === undefined) remaining.textContent = "Preencha os seis atributos para calcular o saldo.";
        else if (balance < 0) remaining.textContent = `Limite excedido em ${-balance} ${balance === -1 ? "ponto" : "pontos"}.`;
        else remaining.textContent = `${balance} ${balance === 1 ? "ponto restante" : "pontos restantes"}`;
    }
    points.addEventListener("change", showRemaining);
    showRemaining();
}

function wireRollControls(root: HTMLElement, selection: AttributeSelection): () => void {
    const rollPanel = root.querySelector<HTMLElement>("[data-attribute-rolls]")!;
    const trigger = rollPanel.querySelector<HTMLButtonElement>("[data-roll-attributes]")!;
    const status = rollPanel.querySelector<HTMLElement>("[data-attribute-roll-status]")!;
    const rolls = rollPanel.querySelector<HTMLElement>("[data-attribute-results]")!;
    const assignmentPanel = rollPanel.querySelector<HTMLElement>("[data-attribute-assignments]")!;
    const assignments = [...assignmentPanel.querySelectorAll<HTMLSelectElement>("select")];
    const errorBanner = root.querySelector<HTMLElement>(".builder-error")!;
    let closed = false;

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
        status.textContent = `Soma dos atributos ${signed(generated.sum)}.`;
        rolls.hidden = false;
        assignmentPanel.hidden = false;
        trigger.hidden = true;
        updateAvailableRolls();
    }

    assignmentPanel.addEventListener("change", updateAvailableRolls);
    trigger.addEventListener("click", async () => {
        if (trigger.disabled || selection.rolled) return;
        trigger.disabled = true;
        status.textContent = "Rolando atributos…";
        try {
            selection.rolled = await requestCreationAttributeRoll();
            if (closed) return;
            const moveFocus = trigger === document.activeElement;
            errorBanner.hidden = true;
            showRolls();
            if (moveFocus) assignments[0]?.focus();
        } catch (error) {
            warn("Criador: falha na rolagem dos atributos", error);
            if (closed) return;
            status.textContent = "A rolagem falhou. Tente novamente.";
            trigger.disabled = false;
        }
    });
    showRolls();
    return () => { closed = true; };
}

export function chooseAttributes(selection: AttributeSelection, options: Pick<StepOptions, "title" | "back" | "content" | "save" | "validate">,
    apply: (traits: AttributeValues) => void) {
    const points = selection.method === "points";
    const panel = points ? `<section class="builder-attribute-method" data-attribute-points>
            <p data-points-remaining role="status"></p>
            <div class="builder-grid">${ATTRIBUTE_KEYS.map(key => select(key, ATTRIBUTES[key], pointOptions, String(selection.points[key] ?? ""), { placeholder: "Selecione" })).join("")}</div>
        </section>` : `<section class="builder-attribute-method" data-attribute-rolls>
            <p>Role 4d6 para cada valor. O menor dado de cada rolagem é descartado.</p>
            <button type="button" data-roll-attributes${selection.rolled ? " hidden" : ""}>Rolar atributos</button>
            <p data-attribute-roll-status role="status"></p>
            <ul class="builder-dice-results" aria-label="Resultados das rolagens" data-attribute-results hidden></ul>
            <div class="builder-grid" data-attribute-assignments hidden>${ATTRIBUTE_KEYS.map(key => select(`roll-${key}`, ATTRIBUTES[key], [], "", { placeholder: "Selecione" })).join("")}</div>
        </section>`;
    return step({ ...options, content: panel + options.content,
        setup(root) {
            const form = root.querySelector("form")!;
            form.addEventListener("change", () => { root.querySelector<HTMLElement>(".builder-error")!.hidden = true; });
            if (points) wirePointControls(root, form);
            else return wireRollControls(root, selection);
        },
        save(data) {
            if (points) selection.points = readChoices(data);
            else selection.assignments = readChoices(data, "roll-");
            options.save?.(data);
        },
        validate(data) {
            const traits = points ? selection.points : selection.assignments;
            const values = Object.values(traits);
            if (points) {
                const balance = attributePointsRemaining(values);
                if (balance === undefined) return "Preencha os seis atributos para continuar.";
                if (balance !== 0) return balance > 0 ? "Distribua todos os pontos restantes para continuar."
                    : `Ajuste os atributos para respeitar o limite de ${ATTRIBUTE_POINT_BUDGET} pontos.`;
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
