export const pages = import.meta.env.MODE === 'pages';
// A previous game used the same Pages origin. Its save slots must stay isolated.
export const saveKey = (name: string) => (pages ? 'geb.guild.' : 'geb.') + name;
