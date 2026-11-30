import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password: string;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  displayName?: string;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  displayName?: string;

  @IsOptional() @IsEmail() @MaxLength(254)
  email?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(72)
  newPassword?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(72)
  currentPassword?: string;

  @IsOptional() @IsString() @MaxLength(2_800_000)
  avatarUrl?: string | null;
}
