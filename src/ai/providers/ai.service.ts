import { HttpException, Injectable } from '@nestjs/common';
import { GenerateWorkoutDto } from '../dto/generate-workout.dto';
import { OpenRouterProvider } from './open-router.provider';
import { AiResponseParserService } from '../services/ai-response-parser/ai-response-parser.service';
import { AiResponseTransformerService } from '../services/ai-response-transformer/ai-response-transformer.service';
import { LoggerService } from '../../logger/logger.service';
import { CreateWorkoutBulkDto } from '../../workouts/dto/bulk';

@Injectable()
export class AiService {
  constructor(
    private readonly openRouterProvider: OpenRouterProvider,
    private readonly parseService: AiResponseParserService,
    private readonly transformerService: AiResponseTransformerService,
    private readonly logger: LoggerService,
  ) {}

  async generateWorkout(
    generateWorkoutDto: GenerateWorkoutDto,
  ): Promise<CreateWorkoutBulkDto[]> {
    try {
      const rawResponse =
        await this.openRouterProvider.generateWorkout(generateWorkoutDto);
      const validateResponse = await this.parseService.parse(rawResponse);
      const workoutPlans =
        this.transformerService.transformToAppFormat(validateResponse);

      this.logger.log(
        `Successfully generated ${workoutPlans.length} workout plans`,
      );

      return workoutPlans;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const contextualMessage = `Failed to generate workout for goal "${generateWorkoutDto.goal}": ${message}`;

      // HttpExceptions carry a deliberate client-facing status (e.g. 400 for
      // an unparsable AI response, 429 from OpenRouter). Wrapping them in a
      // plain Error would turn every failure into a 500, so log the goal for
      // correlation and rethrow the original.
      if (error instanceof HttpException) {
        this.logger.error(contextualMessage);
        throw error;
      }

      const contextualError = new Error(contextualMessage);
      if (error instanceof Error) {
        contextualError.stack = error.stack;
      }
      throw contextualError;
    }
  }
}
