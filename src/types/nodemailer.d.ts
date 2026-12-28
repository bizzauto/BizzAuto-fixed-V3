declare module 'nodemailer' {
  namespace nodemailer {
    interface Transporter {
      sendMail(mail: any): Promise<any>;
      verify(): Promise<boolean>;
      close(): void;
    }

    function createTransport(options?: any): Transporter;
  }

  export = nodemailer;
}
