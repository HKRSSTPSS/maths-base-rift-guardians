import { guardianModel, glitchModel, generatorModel } from '../dist/arena-models.js';
process.stdout.write(JSON.stringify({ guardian:Array.from(guardianModel(true).array()), glitch:Array.from(glitchModel(true).array()), generator:Array.from(generatorModel().array()) }));
