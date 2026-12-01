import { HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Test, TestingModule } from '@nestjs/testing';
import { AxiosError, AxiosHeaders, AxiosResponse } from 'axios';
import { of, throwError } from 'rxjs';
import { OpenRouterProvider } from './open-router.provider';
import { LoggerService } from '../../logger/logger.service';
import ConfigService from '../../config/config.service';
import { GenerateWorkoutDto } from '../dto/generate-workout.dto';

describe('OpenRouterProvider', () => {
  let provider: OpenRouterProvider;

  const mockHttpService = {
    post: jest.fn(),
  };
  const mockLoggerService = {
    log: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  };
  const mockConfigService = {
    getAiConfig: jest.fn().mockReturnValue({
      openRouterApiKey: 'test-key',
      openRouterApiUrl: 'https://openrouter.test/api/v1',
    }),
  };

  const dto: GenerateWorkoutDto = {
    goal: 'Build muscle mass',
    experienceLevel: 'intermediate',
    daysPerWeek: 3,
    durationInMinutes: 60,
  };

  const axiosError = (
    overrides: { status?: number; code?: string } = {},
  ): AxiosError => {
    const config = { headers: new AxiosHeaders() };
    const response = overrides.status
      ? ({
          status: overrides.status,
          data: {},
          statusText: '',
          headers: {},
          config,
        } as AxiosResponse)
      : undefined;
    return new AxiosError(
      'Request failed',
      overrides.code,
      config,
      undefined,
      response,
    );
  };

  const expectHttpException = async (status: HttpStatus, message: string) => {
    const promise = provider.generateWorkout(dto);
    await expect(promise).rejects.toBeInstanceOf(HttpException);
    await expect(promise).rejects.toMatchObject({
      status,
      message: expect.stringContaining(message),
    });
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OpenRouterProvider,
        { provide: HttpService, useValue: mockHttpService },
        { provide: LoggerService, useValue: mockLoggerService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    provider = module.get<OpenRouterProvider>(OpenRouterProvider);

    // The constructor starts loading the prompt template without awaiting it;
    // await a load explicitly so generateWorkout has a compiled template.
    await provider['loadPromptTemplate']();
  });

  it('returns the generated content', async () => {
    mockHttpService.post.mockReturnValue(
      of({ data: { choices: [{ message: { content: '{"plans":[]}' } }] } }),
    );

    await expect(provider.generateWorkout(dto)).resolves.toBe('{"plans":[]}');
    expect(mockHttpService.post).toHaveBeenCalledWith(
      'https://openrouter.test/api/v1/chat/completions',
      expect.objectContaining({ model: 'openai/gpt-4o-mini' }),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-key',
        }),
      }),
    );
  });

  it.each([
    [401, HttpStatus.UNAUTHORIZED, 'authentication failed'],
    [429, HttpStatus.TOO_MANY_REQUESTS, 'rate limit exceeded'],
    [400, HttpStatus.BAD_REQUEST, 'Invalid request'],
  ])(
    'maps an API %i response to HTTP %i',
    async (apiStatus, expectedStatus, message) => {
      mockHttpService.post.mockReturnValue(
        throwError(() => axiosError({ status: apiStatus })),
      );

      await expectHttpException(expectedStatus, message);
    },
  );

  it.each(['ENOTFOUND', 'ECONNREFUSED'])(
    'maps a %s network error to 502',
    async (code) => {
      mockHttpService.post.mockReturnValue(
        throwError(() => axiosError({ code })),
      );

      await expectHttpException(HttpStatus.BAD_GATEWAY, 'Cannot connect');
    },
  );

  it('maps any other axios error to 500 with the original message', async () => {
    mockHttpService.post.mockReturnValue(
      throwError(() => axiosError({ status: 503 })),
    );

    await expectHttpException(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'OpenRouter API error: Request failed',
    );
  });

  it('maps a non-axios error to 500 and logs its message', async () => {
    mockHttpService.post.mockReturnValue(throwError(() => new Error('boom')));

    await expectHttpException(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'OpenRouter API error: boom',
    );
    expect(mockLoggerService.error).toHaveBeenCalledWith(
      'OpenRouter API call failed: boom',
      OpenRouterProvider.name,
    );
  });

  it('returns 502 when the API responds without content', async () => {
    mockHttpService.post.mockReturnValue(of({ data: { choices: [] } }));

    await expectHttpException(HttpStatus.BAD_GATEWAY, 'empty response');
    expect(mockLoggerService.error).toHaveBeenCalledTimes(1);
  });

  it('maps a non-Error rejection to 500', async () => {
    mockHttpService.post.mockReturnValue(throwError(() => 'plain string'));

    await expectHttpException(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'OpenRouter API error: plain string',
    );
  });
});
