import Foundation
import FoundationModels
let input = String(decoding:FileHandle.standardInput.readDataToEndOfFile(),as:UTF8.self)
let parts = input.components(separatedBy:"\nDOCUMENTO\n")
guard parts.count == 2, SystemLanguageModel.default.isAvailable else {exit(1)}
do {
 let session=LanguageModelSession(instructions:parts[0])
 print(try await session.respond(to:parts[1],options:GenerationOptions(temperature:0)).content)
} catch {exit(2)}
