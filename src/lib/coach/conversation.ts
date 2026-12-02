export type CoachContext = {
  page_path?: string;
  ai_provider?: "openai" | "meta";
  current_identity_target?: "broker" | "client" | "crm";
  current_client_id: string | null;
  current_client_name?: string | null;
  current_relationship_client_ids?: string[] | null;
  current_case_id: string | null;
  current_property_id: string | null;
  current_document_id: string | null;
  current_task_id: string | null;
  current_pipeline_stage: string | null;
  current_account_id?: string | null;
  current_email_id?: string | null;
  current_thread_id?: string | null;
  current_event_id?: string | null;
  current_slot?: { start: string; end: string } | null;
  current_action_id?: string | null;
  professional_update?: { id:string; field:"phone"|"email"|"signature"|"fullName"|"professionalTitle"|"agencyName"; value:string; before:string } | null;
  email_question?: { field?:"fullName"|"email"|"phone"|"professionalTitle"|"agencyName"; intent:CoachIntent; question:string } | null;
};
export const emptyCoachContext = (): CoachContext => ({ current_client_id: null, current_case_id: null, current_property_id: null, current_document_id: null, current_task_id: null, current_pipeline_stage: null });
export type CoachConnectionCard = { provider: "google" | "microsoft" | "centris"; action: "connect" | "disconnect" | "inspect"; status: "offered" | "pending" | "verifying" | "verified" | "failed" | "cancelled" | "disconnected" | "connected" | "reconnect" | "unavailable"; services: ("email" | "calendar" | "contacts")[]; accountId?: string; email?: string; verifiedAt?: string | null };
export type CoachCard = { kind: "client" | "case" | "property" | "task" | "document" | "email" | "event" | "connection"; id: string; title: string; detail?: string; href: string; phone?: string; download?: boolean; connection?: CoachConnectionCard };
export type CoachActionRequest = { id: string; mode: "confirm" | "cancel" | "edit" | "profile_confirm" | "profile_cancel"; subject?: string; message?: string; recipient?:string; signature?:string; accountId?:string };
export type CoachReply = { text: string; cards: CoachCard[]; context: CoachContext; choices?: { id: string; label: string }[]; navigate?: string; profileUpdate?: {id:string;field:string;value:string}; draft?: { recipient: string; subject: string; message: string; signature?:string; sender?:string; accountId?:string; accounts?:{id:string;email:string}[] }; approval?: { id: string; label: string; kind: string }; changed?: boolean };
export type CoachMessage = { id: string; text: string; reply: CoachReply | null };
export const coachTools = {
  answer: "Répondre naturellement à une salutation, une question générale, une explication ou un suivi conversationnel sans action. Utiliser les outils spécialisés pour lire le profil, rechercher le CRM ou agir. Ne jamais annoncer une action exécutée par ce seul outil.",
  get_professional_profile: "Lire le profil du courtier connecté (jamais un client). values.fields peut contenir fullName,professionalTitle,agencyName,phone,mobile,email,signature. Aucune écriture.",
  count_clients: "Compter exactement les clients du courtier, sans lister de fiches. role=buyer|seller si explicitement demandé.",
  clarify_identity: "Demander si les coordonnées concernent le courtier ou un client, sans rechercher dans le CRM.",
  list_connections: "Lister les comptes réellement enregistrés et leurs services autorisés.",
  connect_service: "Proposer OAuth officiel. values.provider=google|microsoft, values.service=email|calendar|contacts. query=courriel explicite du compte à reconnecter. Aucun mot de passe dans le chat.",
  disconnect_account: "Préparer une déconnexion/révocation avec confirmation, query=courriel explicite ou compte courant. Jamais déconnecter tous les comptes.",
  get_centris_status: "Vérifier l’état réel de l’intégration Centris; aucune recherche ou transmission sans accès officiel autorisé.",
  link_clients: "Relier deux contacts existants sans les fusionner. values={person1,person2,relationshipType}. Le client courant peut être person1 implicite; demander seulement le contact manquant. person1 est le parent si type=parent. relationshipType=other si aucun type n'est indiqué; ne jamais inventer une relation conjugale. Noms explicites, aucun ID.",
  get_related_client: "Trouver la conjointe/le conjoint ou autre lien du client query (ou courant), values.relationshipType=spouse par défaut.",
  add_related_to_case: "Ajouter le contact relié au dossier du client query. caseType=buyer|seller si précisé. values.relationshipType=spouse par défaut. Jamais tous les dossiers.",
  get_couple_cases: "Dossiers auxquels les deux personnes participent réellement, pour query ou le couple courant. Ne pas inclure les dossiers individuels.",
  draft_relationship_email: "Préparer un courriel pour query ET sa conjointe/son conjoint, en utilisant les deux adresses CRM. capture=instruction. Confirmation d’envoi requise.",
  search_clients: "Chercher un client nommé dans query. Lister seulement sur demande explicite (filter=list, role éventuel). Jamais pour les coordonnées du courtier ni un comptage.",
  search_crm: "Chercher un dossier par son adresse ou titre, ou les dossiers urgents/manquants (filter).",
  get_client: "Lire ou ouvrir le client courant.",
  get_case: "Lire ou ouvrir le dossier courant, éventuellement buyer/seller dans caseType.",
  get_property: "Lire la propriété du dossier.",
  update_property: "Modifier la propriété du dossier via values={address,city,postalCode,propertyType,lotNumber}. Ne pas confondre avec l'adresse personnelle du client.",
  get_tasks: "Lire les tâches. filter=today|overdue|calls|all. Sans personne nommée, toutes les tâches de l'utilisateur.",
  get_documents: "Lister les documents du dossier.",
  get_pipeline: "Lire l'étape du dossier.",
  get_missing_information: "Lire les renseignements et documents manquants du dossier.",
  get_next_best_action: "Lire la prochaine action du dossier.",
  create_client: "Ajouter un client et son projet, ses critères et les rappels explicitement demandés. Transmettre le texte original dans capture.",
  create_case: "Ajouter un projet à un client connu, capture = texte original.",
  update_client: "Modifier téléphone/courriel/adresse via values={phone,email,mailingAddress,city,notes}. Ajouter un rôle via create_case.",
  create_note: "Ajouter une note à la fiche et au dossier courant, contenu dans capture.",
  update_case: "Modifier critères acheteur via values={budget,sectors,addSectors,removeSectors,bedrooms,importantNeeds,propertyType,prequalified}. Aucune valeur non demandée.",
  create_task: "Créer une tâche: title obligatoire et dateExpression (expression originale de date). Si demande explicite de toutes les tâches manquantes: filter=missing.",
  update_task: "Reporter/modifier une tâche résolue par taskQuery ou contexte, title/dateExpression.",
  complete_task: "Terminer une tâche résolue par taskQuery ou contexte.",
  update_pipeline_stage: "Changer l'étape via pipelineStage.",
  revise_email: "Retoucher le brouillon courant sans changer destinataire, sujet ou faits. capture=instruction. Ne jamais envoyer.",
  prepare_email: "Représenter la version finale du brouillon pour confirmation explicite. Ne jamais envoyer.",
  switch_email_account: "Changer seulement le compte expéditeur du brouillon courant. query=courriel du compte si explicite. Demander lequel si ambigu.",
  propose_professional_update: "Proposer l'enregistrement explicite d'un nouveau téléphone/courriel professionnel dans le profil, jamais dans la fiche client. values={field,value}. Confirmation séparée.",
  draft_email: "Préparer un brouillon sans envoyer: subject et instruction dans capture.",
  search_emails: "Chercher courriels (query=nom/adresse/mots exacts). Réponse de Jacques → search_emails,query=Jacques.",
  get_email: "Lire et résumer le courriel courant; query seulement si nouvelle recherche explicite.",
  get_email_thread: "Résumer le fil courant, ou ce qu’il dit/veut. query si nouvelle recherche.",
  get_unread_emails: "Lister courriels non lus.",
  get_recent_emails: "Courriels récents.",
  get_email_attachments: "Lister et ouvrir les pièces jointes du courriel courant; téléchargement Gmail sécurisé côté serveur.",
  reply_email: "Préparer une réponse au courriel courant. capture=instruction utilisateur. Jamais envoyer directement.",
  send_email: "Confirmer l’aperçu courant uniquement lorsque le message dit explicitement Envoie/Confirme.",
  find_emails_needing_reply: "Analyser les fils récents et demandes sans réponse.",
  daily_brief: "Topo depuis hier, ce qui presse, oubli de quelqu’un ou priorité de la journée.",
  get_calendar: "Agenda aujourd’hui/demain/semaine; dateExpression=expression de date originale.",
  search_calendar: "Chercher rendez-vous, query=nom ou lieu, dateExpression=période.",
  check_availability: "Vérifier disponibilité, dateExpression=jour et heure/plage originale.",
  create_calendar_event: "Préparer rendez-vous avec confirmation, title et dateExpression. values.location si lieu explicite.",
  update_calendar_event: "Préparer déplacement du rendez-vous courant ou cherché par query, dateExpression=nouvelle date/heure.",
  delete_calendar_event: "Préparer suppression du rendez-vous courant; confirmation obligatoire.",
  conditional_followup: "Suivi daté s’il ne répond pas. title et dateExpression, lié au fil courant, sans surveillance automatique.",
  search_everywhere: "Tout ce qui concerne query dans CRM, propriétés, tâches, courriels et agenda.",
  phone_call: "Afficher le numéro du client et le lien pour appeler. Aucun appel automatique.",
  unavailable: "Fonction non branchée (SMS, marketing, import, etc.) ou demande incomprise. explanation courte et honnête.",
} as const;
export type CoachTool = keyof typeof coachTools;
export type CoachIntent = { tool: CoachTool; query?: string; caseType?: string; role?: string; filter?: string; title?: string; taskQuery?: string; dateExpression?: string; pipelineStage?: string; capture?: string; subject?: string; explanation?: string; open?: boolean; values?: Record<string, unknown> };
export function parseCoachIntent(input: unknown): CoachIntent {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Je n’ai pas compris la demande. Peux-tu la reformuler ?");
  const obj = input as Record<string, unknown>;
  if (typeof obj.tool !== "string" || !Object.hasOwn(coachTools, obj.tool)) throw new Error("Cette action n’est pas disponible.");
  const result: CoachIntent = { tool: obj.tool as CoachTool };
  for (const key of ["query", "caseType", "role", "filter", "title", "taskQuery", "dateExpression", "pipelineStage", "capture", "subject", "explanation"] as const) {
    if (obj[key] !== undefined && obj[key] !== null) { if (typeof obj[key] !== "string" || obj[key].length > 12000) throw new Error("Paramètre de conversation invalide."); result[key] = obj[key].trim(); }
  }
  if (obj.open !== undefined && obj.open !== null && typeof obj.open !== "boolean") throw new Error("Navigation invalide.");
  result.open = obj.open === true;
  if (obj.values !== undefined && obj.values !== null) { if (typeof obj.values !== "object" || Array.isArray(obj.values)) throw new Error("Valeurs invalides."); result.values = Object.fromEntries(Object.entries(obj.values).filter(([,value]) => value !== null)); }
  return result;
}
export function coachLink(kind: CoachCard["kind"], id: string, caseId?: string | null) {
  const safe = encodeURIComponent(id);
  const base = "/tableau-de-bord";
  if (kind === "connection") return `${base}/reglages/connexions`;
  if (kind === "email" || kind === "event") return `${base}/coach?reference=${safe}`;
  const routes = { client: `${base}/clients/${safe}`, case: `${base}/dossiers/${safe}`, property: `${base}/proprietes/${safe}`, task: `${base}/taches/${safe}`, document: caseId ? `${base}/dossiers/${encodeURIComponent(caseId)}#document-${safe}` : `${base}/telechargements?document=${safe}` };
  return routes[kind];
}
export function selectCoachClient(context: CoachContext, clientId: string): CoachContext {
  return context.current_client_id === clientId ? context : { ...emptyCoachContext(), current_client_id: clientId };
}
export function foldCoach(value: unknown) { return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

/** Reserved contracts for capabilities outside the connected assistant. */
export type FutureCoachTool = "marketing" | "prospection" | "universal_import" | "property_verification" | "centris_preparation" | "SMS" | "client_portal";
export type FutureCoachAction = { tool: FutureCoachTool; available: false; requiresConfirmation: boolean };
