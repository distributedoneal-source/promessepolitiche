// "Dalla stampa" è sospesa: nessuna esecuzione programmata e nessuna chiamata ai siti delle testate.
// Per riattivarla: ripristinare la versione precedente di questo file (con config.schedule) dalla cronologia del repository.
export default async () => new Response('Sezione "Dalla stampa" sospesa', { status: 410 });
