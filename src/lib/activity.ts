import { cardNumber, type Activity, type Notification } from "./types";

const LINK_FIELD: Record<string, string> = { texto: "do texto", arte: "da arte", aberto: "aberto" };

function day(date: unknown) {
  if (typeof date !== "string" || !date) return "";
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

function quote(v: unknown) {
  return `“${String(v ?? "")}”`;
}

/** Frase do histórico, sem o nome de quem fez (ex.: "moveu de A fazer para Ajustes"). */
export function describeActivity(a: Pick<Activity, "kind" | "data">): string {
  const d = a.data ?? {};
  switch (a.kind) {
    case "created":
      return d.from_number
        ? `duplicou este cartão de ${cardNumber(Number(d.from_number))} ${quote(d.from_title)}`
        : `criou este cartão em ${d.column ?? "uma coluna"}`;
    case "moved":
      return `moveu de ${d.from} para ${d.to}`;
    case "renamed":
      return `mudou o título de ${quote(d.from)} para ${quote(d.to)}`;
    case "description":
      return "alterou a descrição";
    case "due_date":
      return d.to ? `definiu o deadline do cliente para ${day(d.to)}` : "removeu o deadline do cliente";
    case "start_date":
      return d.to ? `definiu a data de criação para ${day(d.to)}` : "removeu a data de criação";
    case "labels": {
      const added = (d.added as string[]) ?? [];
      const removed = (d.removed as string[]) ?? [];
      const parts = [];
      if (added.length) parts.push(`adicionou ${added.length > 1 ? "as etiquetas" : "a etiqueta"} ${added.join(", ")}`);
      if (removed.length) parts.push(`removeu ${removed.length > 1 ? "as etiquetas" : "a etiqueta"} ${removed.join(", ")}`);
      return parts.join(" e ");
    }
    case "link":
      return d.to ? `atualizou o link ${LINK_FIELD[String(d.field)] ?? ""}` : `removeu o link ${LINK_FIELD[String(d.field)] ?? ""}`;
    case "completed":
      return "marcou o cartão como concluído";
    case "reopened":
      return "reabriu o cartão";
    case "archived":
      return "arquivou o cartão";
    case "restored":
      return "restaurou o cartão do arquivo";
    case "assigned":
      return `adicionou ${d.user} como responsável`;
    case "unassigned":
      return `removeu ${d.user} dos responsáveis`;
    case "item_added":
      return `adicionou a peça ${quote(d.item)}`;
    case "item_done":
      return `marcou a peça ${quote(d.item)} como pronta`;
    case "item_undone":
      return `desmarcou a peça ${quote(d.item)}`;
    case "item_removed":
      return `removeu a peça ${quote(d.item)}`;
    case "attached":
      return `anexou ${d.file}`;
    case "detached":
      return `removeu o anexo ${d.file}`;
    default:
      return "atualizou o cartão";
  }
}

/** Frase do aviso (sem o nome de quem fez), ex.: "mencionou você em". */
export function describeNotification(n: Pick<Notification, "kind" | "data">): string {
  const d = n.data ?? {};
  switch (n.kind) {
    case "mention":
      return "mencionou você em";
    case "comment":
      return "comentou em";
    case "assigned":
      return "adicionou você como responsável em";
    case "moved":
      return `moveu para ${d.to}`;
    case "due_date":
      return d.to ? `mudou o deadline para ${day(d.to)} em` : "removeu o deadline de";
    case "completed":
      return "concluiu";
    case "reopened":
      return "reabriu";
    case "item_done":
      return `marcou ${quote(d.item)} como pronta em`;
    case "item_undone":
      return `desmarcou ${quote(d.item)} em`;
    case "client_created":
      return "abriu uma nova demanda:";
    default:
      return "atualizou";
  }
}
