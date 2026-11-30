import { Body, Controller, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './auth.guard';
import { LoginDto, RegisterDto, UpdateProfileDto } from './dto';
import { AuthRequest } from './auth.types';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() request: AuthRequest) { return this.auth.getProfile(request.user!.sub); }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  updateProfile(@Req() request: AuthRequest, @Body() dto: UpdateProfileDto) { return this.auth.updateProfile(request.user!.sub, dto); }
}
