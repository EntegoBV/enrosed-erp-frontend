/** The chosen PDF crosses a single navigation, never history, query params or local storage. */
export class MailInvoice {
  constructor(private file: File | null, private readonly owner: string) {}

  take(username?: string): File | null {
    const file = this.file;
    this.file = null;
    return username && username === this.owner ? file : null;
  }
}
