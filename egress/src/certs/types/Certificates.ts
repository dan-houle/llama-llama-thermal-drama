export type Certificates = {
  caCert: string; // PEM, for clients to trust
  leafCert: string; // PEM, served for every allowlisted host
  leafKey: string; // PEM, kept in memory only
};
