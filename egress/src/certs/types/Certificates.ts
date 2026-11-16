export type Certificates = {
  caCert: string; // PEM
  leafCert: string; // PEM, naming every allowed host
  leafKey: string; // PEM, kept in memory only
};
