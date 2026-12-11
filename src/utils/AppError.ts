export class AppError extends Error {
  statusCode: number;
  errors?: string[];

  constructor(message: string, statusCode: number = 400, errors?: string[]) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
    this.errors = errors;
  }
}
